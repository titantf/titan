// What a player owns and can put on, and where each item is worn now: the
// Equip buttons of the shop (#1498). Small on purpose (ids and slots only),
// the shop already has the pictures and names.
import type { OwnedWearable } from "@hype/contracts/inventory";
import { presetOfLayer } from "@hype/contracts/loadout-presets";
import { isPetType } from "@hype/contracts/pets";
import { siteItemOfFunction } from "@hype/contracts/site-items";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";

import { isCollectableTier } from "./collectables";
import { LOADOUT_SLOT_BY_ID, slotsForItem } from "./loadout-slots";
import { CHANGED_LOOK, markedCopies } from "./marked-copies";
import { oid } from "./queries";
import { type WornCandidate, wornCopyOf } from "./worn-copy";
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
	slotsForItem(def)
		.filter((s) => s.category !== "Consumable" || !isCollectableTier(def))
		.map((s) => s.slot);

/** A Flair look is worn at once; a Wardrobe piece only waits in Cosmetics. */
const isFlairLook = (def: WearableDef): boolean =>
	siteItemOfFunction(def.function)?.source === "flair";

/** The copies that look different from their item, by item id, oldest first. */
async function changedCopies(userId: string | ObjectId) {
	const copies = await markedCopies<
		WornCandidate & { _id: ObjectId; itemId: ObjectId }
	>({ userId: oid(userId), ...NOT_WRAPPED }, CHANGED_LOOK, {
		itemId: 1,
		paint: 1,
		styles: 1,
		titleSize: 1,
		unusual: 1,
	});
	return Map.groupBy(copies, (copy) => String(copy.itemId));
}

/**
 * The oldest copy of each item the player has, presents left out. Those are
 * looked up first, as in ./present-view.ts: the index that answers the rest
 * holds `_id` and not `wrap`, so a filter on `wrap` would read every copy.
 */
async function oldestCopies(userId: string | ObjectId) {
	const presents = await InventoryItemModel.find(
		{ userId, "wrap.by": { $type: "objectId" as const } },
		{ _id: 1 }
	).lean();
	const match = {
		userId: oid(userId),
		...(presents.length > 0
			? { _id: { $nin: presents.map((row) => row._id) } }
			: {}),
	};
	return await InventoryItemModel.aggregate<{ _id: ObjectId; copy: ObjectId }>([
		{ $match: match },
		{ $group: { _id: "$itemId", copy: { $min: "$_id" } } },
	]);
}

/**
 * The player's own items that have an Equip button, one entry per item: of
 * several copies the best one (./worn-copy.ts), since the slot keeps the copy.
 * No pets (#1608): each is another one, so its own window puts it on.
 */
export async function ownedWearables(
	userId: string | ObjectId
): Promise<OwnedWearable[]> {
	const [copies, rows, changed] = await Promise.all([
		oldestCopies(userId),
		LoadoutSlotModel.find({ itemId: { $ne: null }, userId })
			.sort({ preset: 1, slot: 1 })
			.lean(),
		changedCopies(userId),
	]);
	const defs = await StoreItemModel.find(
		{ _id: { $in: copies.map((c) => c._id) } },
		{ function: 1, parentId: 1, quality: 1, type: 1 }
	).lean();
	const copyOf = new Map(copies.map((c) => [String(c._id), String(c.copy)]));
	// A pick for one class counts as worn in its preset, once per slot.
	const places = new Map(
		rows.map(({ itemId, preset: layer, slot }) => {
			const preset = presetOfLayer(layer);
			return [`${itemId}:${preset}:${slot}`, { itemId, preset, slot }];
		})
	);
	const worn = Map.groupBy(places.values(), (r) => String(r.itemId));
	return defs.flatMap((def): OwnedWearable[] => {
		const itemId = String(def._id);
		const best = wornCopyOf(changed.get(itemId) ?? []);
		const id = best ? String(best._id) : copyOf.get(itemId);
		const slots = isPetType(def.type) ? [] : equipSlotIds(def);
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
