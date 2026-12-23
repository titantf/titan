// What a player owns and can put on, and where each item is worn now: the
// Equip buttons of the shop (#1498). Small on purpose (ids and slots only),
// the shop already has the pictures and names.
import type { OwnedWearable } from "@hype/contracts/inventory";
import { siteItemOfFunction } from "@hype/contracts/site-items";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";

import { isCollectableTier } from "./collectables";
import { LOADOUT_SLOT_BY_ID, slotsForType } from "./loadout-slots";
import { oid } from "./queries";
import { NOT_WRAPPED } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;

interface WearableDef {
	function?: string | null;
	parentId?: unknown;
	quality?: string | null;
	type?: string | null;
}

/** Loadout slots an item fits, as `equipItem` accepts them. */
export const equipSlotIds = (def: WearableDef): number[] =>
	slotsForType(def.type ?? "")
		.filter((s) => s.category !== "Consumable" || !isCollectableTier(def))
		.map((s) => s.slot);

/** A Flair look is worn at once; a Wardrobe piece only waits in Cosmetics. */
const isFlairLook = (def: WearableDef): boolean =>
	siteItemOfFunction(def.function)?.source === "flair";

/** The player's own items that have an Equip button, one entry per item. */
export async function ownedWearables(
	userId: string | ObjectId
): Promise<OwnedWearable[]> {
	const [copies, rows] = await Promise.all([
		InventoryItemModel.aggregate<{ _id: ObjectId; copy: ObjectId }>([
			{ $match: { userId: oid(userId), ...NOT_WRAPPED } },
			{ $group: { _id: "$itemId", copy: { $min: "$_id" } } },
		]),
		LoadoutSlotModel.find({ itemId: { $ne: null }, userId })
			.sort({ preset: 1, slot: 1 })
			.lean(),
	]);
	const defs = await StoreItemModel.find(
		{ _id: { $in: copies.map((c) => c._id) } },
		{ function: 1, parentId: 1, quality: 1, type: 1 }
	).lean();
	const copyOf = new Map(copies.map((c) => [String(c._id), String(c.copy)]));
	const worn = Map.groupBy(rows, (r) => String(r.itemId));
	return defs.flatMap((def): OwnedWearable[] => {
		const itemId = String(def._id);
		const id = copyOf.get(itemId);
		const slots = equipSlotIds(def);
		if (!id || (slots.length === 0 && !isFlairLook(def))) {
			return [];
		}
		return [
			{
				id,
				itemId,
				slots,
				worn: (worn.get(itemId) ?? []).flatMap((r) => {
					const label = LOADOUT_SLOT_BY_ID.get(r.slot)?.label;
					return label ? [{ label, preset: r.preset, slot: r.slot }] : [];
				}),
			},
		];
	});
}
