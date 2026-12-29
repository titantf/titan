// "Random Item" loadout slots (legacy store_loadout item_id 0): the favourite
// pool a random slot rolls from, and the website view of each random slot
// (the item the game uses now and how many favourites fit). The roll itself
// is written by the game items domain (services/game/items/rolls.ts), which
// owns `GameLoadoutRoll`; this module only reads it.
import type { ItemCopyView } from "@hype/contracts/item-copy";
import {
	GameLoadoutRollModel,
	InventoryItemModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";
import { loadoutSlotKeyOf } from "@hype/game-contract";

import {
	fitsSlot,
	type ItemDefView,
	LOADOUT_SLOT_BY_ID,
	type StoreItemLike,
	toItemDefView,
} from "./catalog";
import { isCollectableTier } from "./collectables";
import { inventoryCopies, withCopy } from "./item-copies";
import { oid } from "./queries";
import { NOT_WRAPPED } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;
type Id = string | ObjectId;

export interface FavouriteRow {
	inventoryId: ObjectId;
	item: StoreItemLike & { _id: ObjectId };
}

/**
 * Every favourite inventory row of the user with its item definition, oldest
 * row first (a stable order, so a fair index picks the same row on replay).
 * Never a present (#1351): the game does not roll one, and a count with it
 * would tell what kind of item is inside (#4677).
 */
export async function favouritePool(
	userId: Id,
	session?: ClientSession
): Promise<FavouriteRow[]> {
	const agg = InventoryItemModel.aggregate<{
		_id: ObjectId;
		item: FavouriteRow["item"];
	}>([
		{ $match: { favourite: true, userId: oid(userId), ...NOT_WRAPPED } },
		{ $sort: { _id: 1 } },
		{
			$lookup: {
				as: "item",
				foreignField: "_id",
				from: StoreItemModel.collection.name,
				localField: "itemId",
			},
		},
		{ $unwind: "$item" },
		{ $project: { item: 1 } },
	]);
	const rows = await (session ? agg.session(session) : agg);
	return rows.map((r) => ({ inventoryId: r._id, item: r.item }));
}

/** `GameLoadoutRoll.slot` of a preset slot (`<preset>:<slot key>`). */
export const rollSlotId = (preset: number, key: string) => `${preset}:${key}`;

/**
 * Rows of the pool that fit a slot category (legacy `LIKE %category%`).
 * Collectable tiers never roll into a "Random Item" slot (#821).
 */
export const poolFor = (pool: readonly FavouriteRow[], category: string) =>
	pool.filter(
		(r) => fitsSlot(r.item.type ?? "", category) && !isCollectableTier(r.item)
	);

/** Distinct favourite item definitions that fit a slot category. */
export const poolSizeOf = (pool: readonly FavouriteRow[], category: string) =>
	new Set(poolFor(pool, category).map((r) => String(r.item._id))).size;

export interface RandomSlotDetail {
	poolSize: number;
	/** The copy it rolled, with what that copy has. */
	rolled: (ItemDefView & ItemCopyView) | null;
}

/**
 * Details of the random slots in `slots` (`preset` and numeric `slot` of
 * `LoadoutSlot` rows), keyed `<preset>:<slot>`. A roll counts only while its
 * row is still an owned favourite, exactly as the game's `loadout` section
 * resolves it.
 */
export async function randomSlotDetails(
	userId: Id,
	slots: readonly { preset: number; slot: number }[]
): Promise<Map<string, RandomSlotDetail>> {
	const out = new Map<string, RandomSlotDetail>();
	if (slots.length === 0) {
		return out;
	}
	const [pool, rolls] = await Promise.all([
		favouritePool(userId),
		GameLoadoutRollModel.find(
			{ userId: oid(userId) },
			{ inventoryId: 1, slot: 1 }
		).lean(),
	]);
	const copies = await inventoryCopies(
		rolls.map((r) => r.inventoryId).filter(Boolean),
		userId
	);
	const itemByRow = new Map(
		pool.map(({ inventoryId, item }) => {
			const id = String(inventoryId);
			return [id, withCopy(toItemDefView(item), copies.get(id))];
		})
	);
	const rollBySlot = new Map(rolls.map((r) => [r.slot, r.inventoryId]));
	for (const { preset, slot } of slots) {
		const def = LOADOUT_SLOT_BY_ID.get(slot);
		const key = loadoutSlotKeyOf(slot);
		if (!(def && key)) {
			continue;
		}
		const rolledRow = rollBySlot.get(rollSlotId(preset, key));
		out.set(`${preset}:${slot}`, {
			poolSize: poolSizeOf(pool, def.category),
			rolled: rolledRow ? (itemByRow.get(String(rolledRow)) ?? null) : null,
		});
	}
	return out;
}
