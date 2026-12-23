// Loadout — loadout.php / load_inventory_items_for_loadout.php (reads) and
// equip_item.php, random_item.php, unequip_item.php,
// unequip_all.php and the active preset (loadout.php POST loadout_preset).

import { otherNameTagSlot } from "@hype/contracts/name-tags";
import { TITLE_ITEM_TYPE, TITLE_SLOT_ID } from "@hype/contracts/player-titles";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { type TxOptions, withTransaction } from "@hype/db/lib/tx";

import { takeOffLostLook } from "../flair/lost-look";
import { forgetEquippedTitle } from "../titles/equipped";
import {
	canRandomizeSlot,
	escapeRegex,
	fitsSlot,
	type ItemDefView,
	LOADOUT_PRESETS,
	LOADOUT_SLOT_BY_ID,
	LOADOUT_SLOTS,
	type LoadoutSlotDef,
	type StoreItemLike,
	toItemDefView,
} from "./catalog";
import { assertNotCollectable } from "./collectables";
import { InventoryError, itemNotFound } from "./errors";
import { assertEquippableEffect } from "./item-text";
import type { Owner } from "./items";
import { randomSlotDetails } from "./loadout-random";
import { oid, RARITY_HIGH_FIRST } from "./queries";
import { sortSpec } from "./sort";
import { NOT_WRAPPED, refuseIfWrapped } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;
type Id = string | ObjectId;

/**
 * Unequip item definitions the user no longer owns a copy of (sold, deleted,
 * consumed, deposited, listed, traded or refunded). Call it inside the same
 * transaction as the removal. With `itemIds` only those definitions are
 * checked; without, every equipped slot of the user is re-validated.
 * Returns the number of slots cleared. A look worn on the website whose last
 * copy left comes off as well (../flair/lost-look.ts).
 */
export async function pruneLoadout(
	userId: Id,
	{ itemIds, session }: { itemIds?: Id[]; session?: ClientSession } = {}
): Promise<number> {
	await takeOffLostLook(userId, session);
	const candidates = itemIds
		? [...new Set(itemIds.map(String))]
		: (
				await LoadoutSlotModel.distinct(
					"itemId",
					{ itemId: { $ne: null }, userId },
					{ session }
				)
			).map(String);
	if (candidates.length === 0) {
		return 0;
	}
	const owned = new Set(
		// A wrapped present (#1351) does not keep its definition worn.
		(
			await InventoryItemModel.distinct(
				"itemId",
				{ itemId: { $in: candidates }, userId, ...NOT_WRAPPED },
				{ session }
			)
		).map(String)
	);
	const gone = candidates.filter((id) => !owned.has(id));
	if (gone.length === 0) {
		return 0;
	}
	const wornTitle = await LoadoutSlotModel.exists({
		itemId: { $in: gone },
		slot: TITLE_SLOT_ID,
		userId,
	}).session(session ?? null);
	const res = await LoadoutSlotModel.deleteMany(
		{ itemId: { $in: gone }, userId },
		{ session }
	);
	if (wornTitle) {
		forgetEquippedTitle(userId);
	}
	return res.deletedCount;
}

function assertSlot(preset: number, slot: number): LoadoutSlotDef {
	if (!Number.isInteger(preset) || preset < 0 || preset >= LOADOUT_PRESETS) {
		throw new InventoryError(400, "INVALID_PRESET", "Invalid loadout preset.");
	}
	const def = LOADOUT_SLOT_BY_ID.get(slot);
	if (!def) {
		throw new InventoryError(400, "INVALID_SLOT", "Invalid loadout slot.");
	}
	return def;
}

async function upsertSlot(
	owner: Owner,
	preset: number,
	slot: number,
	itemId: ObjectId | null,
	session?: ClientSession
) {
	await LoadoutSlotModel.updateOne(
		{ preset, slot, userId: owner.userId },
		{
			$set: { itemId, steamId: owner.steamId },
			$setOnInsert: { preset, slot, userId: owner.userId },
		},
		// No `session` key at all without one: an explicit `session: undefined`
		// would opt out of an ambient transaction (game events, @hype/db tx).
		session ? { session, upsert: true } : { upsert: true }
	);
}

/**
 * Point the slot the user's copies of `itemId` remember (the default slot of
 * their next equip) from `from` to `to`, for a release that moves an item to
 * another slot. Only the slot changes: never the owner or the row.
 */
export async function moveRememberedSlot(
	userId: Id,
	itemId: Id,
	slots: { from: number; to: number },
	session: ClientSession
): Promise<void> {
	await InventoryItemModel.updateMany(
		{ itemId, loadoutSlot: slots.from, userId },
		{ $set: { loadoutSlot: slots.to } },
		{ session }
	);
}

/**
 * Equip an owned item (by InventoryItem id); stores the item definition like
 * legacy. Runs in a transaction that also writes the inventory row, so it
 * conflicts with a concurrent sell/delete/deposit of that row instead of
 * equipping an item that is being removed. With a session already in a
 * transaction it joins that one, so it sees a copy granted there.
 */
export function equipItem(
	owner: Owner,
	inventoryId: Id,
	preset: number,
	slot: number,
	options?: TxOptions
) {
	return withTransaction(async (session) => {
		const def = assertSlot(preset, slot);
		// A wrapped present (#1351) is never worn: ITEM_WRAPPED.
		const row = await InventoryItemModel.findOneAndUpdate(
			{ _id: inventoryId, userId: owner.userId, ...NOT_WRAPPED },
			{ $set: { loadoutSlot: slot } },
			{ returnDocument: "after", session }
		).lean();
		if (!row) {
			await refuseIfWrapped(
				{ _id: inventoryId, userId: owner.userId },
				"equipped",
				session
			);
			throw itemNotFound();
		}
		const item = await StoreItemModel.findById(row.itemId, null, {
			session,
		}).lean();
		if (!item) {
			throw itemNotFound();
		}
		if (!fitsSlot(item.type ?? "", def.category)) {
			throw new InventoryError(
				400,
				"WRONG_SLOT",
				`This item cannot be equipped in the ${def.label} slot.`
			);
		}
		assertEquippableEffect(item);
		// A collectable tier is worn as a cosmetic but never used (#821).
		if (def.category === "Consumable") {
			assertNotCollectable(item, "equip");
		}
		const movedFrom = await moveFromPartnerSlot(
			owner,
			preset,
			slot,
			item._id,
			session
		);
		await upsertSlot(owner, preset, slot, item._id, session);
		if (slot === TITLE_SLOT_ID) {
			forgetEquippedTitle(owner.userId);
		}
		const favourite = await InventoryItemModel.exists({
			favourite: true,
			itemId: item._id,
			userId: owner.userId,
		}).session(session);
		return {
			...def,
			favourite: Boolean(favourite),
			item: toItemDefView(item),
			/** The other name tag slot this item was taken out of, or null. */
			movedFrom,
			poolSize: null,
			random: false,
			rolled: null,
		};
	}, options);
}

/**
 * One name tag is never worn in both name tag slots: equipping it into one
 * takes it out of the other (same preset), in the same transaction. Returns
 * the slot it was taken from, or null.
 */
async function moveFromPartnerSlot(
	owner: Owner,
	preset: number,
	slot: number,
	itemId: ObjectId,
	session: ClientSession
): Promise<number | null> {
	const other = otherNameTagSlot(slot);
	if (other === null) {
		return null;
	}
	const res = await LoadoutSlotModel.deleteOne(
		{ itemId, preset, slot: other, userId: owner.userId },
		{ session }
	);
	return res.deletedCount > 0 ? other : null;
}

/**
 * "Random Item" (item_id 0): a favourite of the slot category, rolled by the
 * game items domain (services/game/items/rolls.ts) right away and on every connect.
 * Never the title slot: a title is only shown when the player picks it (#945).
 */
export async function randomizeSlot(
	owner: Owner,
	preset: number,
	slot: number,
	session?: ClientSession
) {
	const def = assertSlot(preset, slot);
	if (!canRandomizeSlot(slot)) {
		throw new InventoryError(
			400,
			"NOT_RANDOM",
			`The ${def.label} slot cannot be random.`
		);
	}
	await upsertSlot(owner, preset, slot, null, session);
	return { ...def, favourite: false, item: null, random: true };
}

export async function unequipSlot(owner: Owner, preset: number, slot: number) {
	const def = assertSlot(preset, slot);
	await LoadoutSlotModel.deleteOne({ preset, slot, userId: owner.userId });
	if (slot === TITLE_SLOT_ID) {
		forgetEquippedTitle(owner.userId);
	}
	return {
		...def,
		favourite: false,
		item: null,
		poolSize: null,
		random: false,
		rolled: null,
	};
}

export async function clearPreset(owner: Owner, preset: number) {
	if (!Number.isInteger(preset) || preset < 0 || preset >= LOADOUT_PRESETS) {
		throw new InventoryError(400, "INVALID_PRESET", "Invalid loadout preset.");
	}
	const res = await LoadoutSlotModel.deleteMany({
		preset,
		userId: owner.userId,
	});
	forgetEquippedTitle(owner.userId);
	return { cleared: res.deletedCount };
}

export async function setActivePreset(owner: Owner, preset: number) {
	if (!Number.isInteger(preset) || preset < 0 || preset >= LOADOUT_PRESETS) {
		throw new InventoryError(400, "INVALID_PRESET", "Invalid loadout preset.");
	}
	await ProfileModel.updateOne(
		{ userId: owner.userId },
		{ $set: { "gameSettings.loadoutPreset": preset } }
	);
	// Another preset may hold another title (or none).
	forgetEquippedTitle(owner.userId);
	return { preset };
}

/* ---------------------------------- reads --------------------------------- */

export interface LoadoutSlotView extends LoadoutSlotDef {
	favourite: boolean;
	item: ItemDefView | null;
	/** Random slots: favourite item definitions that fit (null otherwise). */
	poolSize: number | null;
	random: boolean;
	/** Random slots: the favourite the game uses now. */
	rolled: ItemDefView | null;
}

/**
 * loadout.php: every preset with every slot. Slots whose item the user no
 * longer owns are shown empty (defence in depth; removal paths prune them).
 * Random slots carry their current roll and the size of their favourite pool.
 */
export async function getLoadout(userId: Id) {
	const rows = await LoadoutSlotModel.find({ userId }).lean();
	const itemIds = [
		...new Set(rows.filter((r) => r.itemId).map((r) => String(r.itemId))),
	];
	const [defs, owned, favs, random] = await Promise.all([
		StoreItemModel.find({ _id: { $in: itemIds } }).lean(),
		InventoryItemModel.distinct("itemId", {
			itemId: { $in: itemIds },
			userId,
		}),
		InventoryItemModel.distinct("itemId", {
			favourite: true,
			itemId: { $in: itemIds },
			userId,
		}),
		randomSlotDetails(
			userId,
			rows.filter((r) => !r.itemId)
		),
	]);
	const ownedSet = new Set(owned.map(String));
	const defMap = new Map(
		defs
			.filter((d) => ownedSet.has(String(d._id)))
			.map((d) => [String(d._id), toItemDefView(d as StoreItemLike)])
	);
	const favSet = new Set(favs.map(String));
	const bySlot = new Map(rows.map((r) => [`${r.preset}:${r.slot}`, r]));
	const presets = Array.from({ length: LOADOUT_PRESETS }, (_, preset) => ({
		preset,
		slots: LOADOUT_SLOTS.map((def): LoadoutSlotView => {
			const row = bySlot.get(`${preset}:${def.slot}`);
			const id = row?.itemId ? String(row.itemId) : null;
			const isRandom = Boolean(row && !row.itemId);
			const details = isRandom
				? random.get(`${preset}:${def.slot}`)
				: undefined;
			return {
				...def,
				favourite: id ? favSet.has(id) : false,
				item: id ? (defMap.get(id) ?? null) : null,
				poolSize: isRandom ? (details?.poolSize ?? 0) : null,
				random: isRandom,
				rolled: details?.rolled ?? null,
			};
		}),
	}));
	return { presets };
}

/** One slot of `getLoadout` (the answer of a slot change). */
export async function getLoadoutSlot(
	userId: Id,
	preset: number,
	slot: number
): Promise<LoadoutSlotView> {
	const def = assertSlot(preset, slot);
	const { presets } = await getLoadout(userId);
	return (
		presets[preset]?.slots.find((s) => s.slot === slot) ?? {
			...def,
			favourite: false,
			item: null,
			poolSize: null,
			random: false,
			rolled: null,
		}
	);
}

/** load_inventory_items_for_loadout.php: owned items of a category, grouped per item. */
export async function loadoutOptions(userId: Id, category: string) {
	// The title slot takes "Player Title" only (`fitsSlot`), nothing that
	// merely contains the words.
	const type =
		category === TITLE_ITEM_TYPE
			? TITLE_ITEM_TYPE
			: { $regex: escapeRegex(category) };
	const rows = await InventoryItemModel.aggregate<{
		_id: ObjectId;
		count: number;
		favourite: boolean;
		firstId: ObjectId;
		item: StoreItemLike;
	}>([
		{ $match: { userId: oid(userId) } },
		{ $sort: { _id: 1 } },
		{
			$group: {
				_id: "$itemId",
				count: { $sum: 1 },
				favourite: { $max: "$favourite" },
				firstId: { $first: "$_id" },
			},
		},
		{
			$lookup: {
				as: "item",
				foreignField: "_id",
				from: StoreItemModel.collection.name,
				localField: "_id",
			},
		},
		{ $unwind: "$item" },
		{ $match: { "item.type": type } },
		{
			$set: {
				rarity: { $indexOfArray: [RARITY_HIGH_FIRST, "$item.quality"] },
			},
		},
		{ $sort: sortSpec(["rarity", 1], ["favourite", -1], ["item.name", 1]) },
	]);
	return rows
		.map((r) => ({
			...toItemDefView(r.item),
			count: r.count,
			favourite: Boolean(r.favourite),
			id: String(r.firstId),
			rank: RARITY_HIGH_FIRST.indexOf(r.item.quality as never),
		}))
		.sort(
			(a, b) =>
				(a.rank === -1 ? 99 : a.rank) - (b.rank === -1 ? 99 : b.rank) ||
				Number(b.favourite) - Number(a.favourite) ||
				a.name.localeCompare(b.name)
		)
		.map(({ rank: _rank, ...rest }) => rest);
}
