// Snapshot sections of the items domain: `inventory` (private) and `loadout`
// (public). Both loaders are deterministic: they only read stored state (the
// random-from-favourites choices come from `GameLoadoutRoll`) and emit keys in
// a fixed order, so the snapshot ETag is stable.
import {
	GameLoadoutRollModel,
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";
import type {
	InventorySection,
	LoadoutSection,
	LoadoutSlotView,
} from "@hype/game-contract";
import { LOADOUT_SLOT_KEYS } from "@hype/game-contract";

import { withEffectFunctions } from "../../inventory";
import type { SectionLoadCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import type { ItemDefLike } from "./common";
import {
	activePreset,
	EMPTY_ITEM_FIELDS,
	itemFields,
	itemRefOf,
	rollSlotId,
	slotKeyOfId,
} from "./common";
import { safeSteamTradeUrl } from "./trade";

/** Legacy hard-coded perk items (`titan/item/loadout/function.sp:52`). */
export const PERK_ITEM_IDS = { spoiler: 142 } as const;

const sortedRecord = (entries: Map<string, number>) =>
	Object.fromEntries(
		[...entries.entries()].sort(([a], [b]) => (a < b ? -1 : 1))
	);

const oid = (id: unknown) => new mongoose.Types.ObjectId(String(id));

export async function loadInventorySection(
	ctx: SectionLoadCtx
): Promise<InventorySection> {
	if (!(ctx.userId && ctx.profile)) {
		return {
			byType: {},
			consumables: {},
			maxSlots: 0,
			perks: { spoiler: false },
			hasSteamTradeUrl: false,
			used: 0,
		};
	}
	const groups = await InventoryItemModel.aggregate<{
		_id: ObjectId;
		n: number;
	}>([
		{ $match: { userId: oid(ctx.userId) } },
		{ $group: { _id: "$itemId", n: { $sum: 1 } } },
	]);
	const defs = await StoreItemModel.find(
		{ _id: { $in: groups.map((g) => g._id) } },
		{ legacyId: 1, type: 1 }
	).lean<(ItemDefLike & { _id: ObjectId })[]>();
	const defById = new Map(defs.map((d) => [String(d._id), d]));
	const byType = new Map<string, number>();
	const consumables = new Map<string, number>();
	let used = 0;
	let spoiler = false;
	for (const g of groups) {
		used += g.n;
		const def = defById.get(String(g._id));
		if (!def) {
			continue;
		}
		const type = def.type ?? "";
		byType.set(type, (byType.get(type) ?? 0) + g.n);
		if (type === "Consumable") {
			const ref = itemRefOf(def);
			consumables.set(ref, (consumables.get(ref) ?? 0) + g.n);
		}
		if (def.legacyId === PERK_ITEM_IDS.spoiler) {
			spoiler = true;
		}
	}
	return {
		byType: sortedRecord(byType),
		consumables: sortedRecord(consumables),
		maxSlots: Math.max(0, Math.trunc(Number(ctx.profile.maxSlots ?? 0))),
		perks: { spoiler },
		hasSteamTradeUrl: safeSteamTradeUrl(ctx.profile.tradeUrl) !== "",
		used,
	};
}

export async function loadLoadoutSection(
	ctx: SectionLoadCtx
): Promise<LoadoutSection> {
	if (!(ctx.userId && ctx.profile)) {
		return { preset: 0, slots: {} };
	}
	const userId = oid(ctx.userId);
	const preset = activePreset(ctx.profile);
	const [rows, rolls] = await Promise.all([
		LoadoutSlotModel.find({ preset, userId }, { itemId: 1, slot: 1 }).lean(),
		GameLoadoutRollModel.find(
			{ slot: { $regex: `^${preset}:` }, userId },
			{ inventoryId: 1, slot: 1 }
		).lean(),
	]);
	const rollRows = await InventoryItemModel.find(
		{
			_id: { $in: rolls.map((r) => r.inventoryId).filter(Boolean) },
			favourite: true,
			userId,
		},
		{ itemId: 1 }
	).lean();
	const rollItemOf = new Map(rollRows.map((r) => [String(r._id), r.itemId]));
	const itemIds = [
		...rows.map((r) => r.itemId).filter(Boolean),
		...rollRows.map((r) => r.itemId),
	];
	// Text items carry the function the game shows (the owner's own text of
	// a blank item, checked again), never the raw stored one.
	const defs = await withEffectFunctions(
		userId,
		await StoreItemModel.find(
			{ _id: { $in: itemIds } },
			{ function: 1, legacyId: 1, name: 1, quality: 1, type: 1 }
		).lean()
	);
	const defById = new Map(defs.map((d) => [String(d._id), d]));
	const rollBySlot = new Map(rolls.map((r) => [r.slot, r]));
	const bySlot = new Map<string, LoadoutSlotView>();
	for (const row of rows) {
		const key = slotKeyOfId(row.slot);
		if (!key) {
			continue;
		}
		if (row.itemId) {
			const def = defById.get(String(row.itemId));
			if (def) {
				bySlot.set(key, { ...itemFields(def), random: false });
			}
			continue;
		}
		const roll = rollBySlot.get(rollSlotId(preset, key));
		const itemId = roll?.inventoryId
			? rollItemOf.get(String(roll.inventoryId))
			: undefined;
		const def = itemId ? defById.get(String(itemId)) : undefined;
		bySlot.set(key, {
			...(def ? itemFields(def) : EMPTY_ITEM_FIELDS),
			random: true,
		});
	}
	const slots: Record<string, LoadoutSlotView> = {};
	for (const key of LOADOUT_SLOT_KEYS) {
		const view = bySlot.get(key);
		if (view) {
			slots[key] = view;
		}
	}
	return { preset, slots };
}
