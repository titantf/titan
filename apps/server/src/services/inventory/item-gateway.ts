// THE item gateway. Every creation, change of hands and removal of an
// inventory row goes through one of the functions below, and each of them
// writes the ItemHistory entry in the same transaction (pass the session).
// Copies a game holds have the same gateway in ./item-gateway-hold.ts.
//
// No other file in apps/server/src may create or delete an InventoryItem or
// write its owner: item-gateway.ratchet.test.ts scans the source and fails.
// New features call these; they never touch InventoryItemModel themselves.
//
//   createCopies    new rows (grants, purchases, drops, rewards)     created
//   endCopy/-ies    remove for good (use, delete, sell back, refund)  used | destroyed
//   handOver        same row, new owner (trade, sale to a buy order) traded | sold
//   spendFromStack  one unit of an old stack; the row ends when empty used
//   wearDownCopy    a kept weapon's durability, only down (#1599)    -
//   moveToMarket    row leaves for a listing (snapshot carries it)   listed
//   moveFromMarket  row comes back for the buyer or the seller       sold | unlisted
//
// Per-copy data (the serial, the item level) travels in one place: the
// field lists ITEM_COPY_FIELDS / BANK_COPY_FIELDS (packages/db items model).
import { InventoryItemModel, ITEM_COPY_FIELDS, mongoose } from "@hype/db";
import type { KeptWeapon } from "@hype/game-contract";

import type { NewBountyHead } from "../bounty-heads/view";
import { assertNoMedals } from "../medals/locked";
import { recordDrops, recordGiftDrops } from "./item-drops";
import type { InventoryRowLean, ItemOwner } from "./item-gateway-rows";
import {
	type ItemCause,
	type ItemEnd,
	type ItemRef,
	recordCreated,
	recordItemEvents,
	reserveSerials,
} from "./item-history";
import { originOfCause, type StoredItemOrigin } from "./item-origin";
import { levelDefsOf, missingLevels, rollItemLevel } from "./levels";

export type { InventoryRowLean, ItemOwner } from "./item-gateway-rows";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;
type Id = string | ObjectId;

/** The listed fields of `source` that are set (per-copy data of one hop). */
export function pickCopyData(
	source: object,
	fields: readonly string[]
): Record<string, unknown> {
	const data: Record<string, unknown> = {};
	for (const field of fields) {
		const value = (source as Record<string, unknown>)[field];
		if (value !== undefined && value !== null) {
			data[field] = value;
		}
	}
	return data;
}

/* --------------------------------- create --------------------------------- */

export interface CopyGrant {
	/** Whose head a Bounty Head is (#52), written on every row of the grant. */
	bountyHead?: NewBountyHead;
	itemId: Id;
	owner: ItemOwner;
	/** Credits (cents) paid per unit in the shop; caps the 60% buy-back. */
	paidPrice?: number;
	quantity: number;
	/** The effect id of an Unusual title (#1449), written on every row of the grant. */
	unusual?: number;
	/** A kept MvM weapon as it dropped (#1348), written on every row of the grant. */
	weapon?: KeptWeapon;
}

/**
 * Create `quantity` rows (one copy each) per grant, each with a new serial,
 * its own item level (rolled here by the server from the definition's range,
 * never from a caller value; ./levels.ts) and its first history entry;
 * drops, unboxes, crafts, rewards, shop gifts and staff grants also get one
 * drops-feed row per grant.
 * Returns the new row ids per grant.
 */
export async function createCopies(
	grants: readonly CopyGrant[],
	cause: ItemCause,
	session: ClientSession
): Promise<ObjectId[][]> {
	const total = grants.reduce((sum, g) => sum + g.quantity, 0);
	if (total === 0) {
		return grants.map(() => []);
	}
	const serials = await reserveSerials(total);
	const levelDefs = await levelDefsOf(
		grants.map((g) => g.itemId),
		session
	);
	const at = new Date();
	// A shop gift or a staff grant is marked on the copy (#1053).
	const origin = originOfCause(cause, at);
	const docs = grants.flatMap((g) =>
		Array.from({ length: g.quantity }, () => {
			const level = rollItemLevel(levelDefs.get(String(g.itemId)));
			return {
				...(g.bountyHead ? { bountyHead: g.bountyHead } : {}),
				itemId: g.itemId,
				...(level === undefined ? {} : { level }),
				...(origin ? { origin } : {}),
				...(g.paidPrice === undefined ? {} : { paidPrice: g.paidPrice }),
				quantity: 1,
				serial: serials.shift() as number,
				steamId: g.owner.steamId,
				unseen: true,
				...(g.unusual === undefined ? {} : { unusual: g.unusual }),
				userId: g.owner.userId,
				...(g.weapon ? { weapon: g.weapon } : {}),
			};
		})
	);
	const rows = await InventoryItemModel.insertMany(docs, { session });
	await recordCreated(
		rows.map((row) => ({
			_id: row._id,
			itemId: row.itemId,
			serial: row.serial as number,
			userId: row.userId,
		})),
		cause,
		session,
		at
	);
	const ids: ObjectId[][] = [];
	const drops: Parameters<typeof recordDrops>[0][number][] = [];
	let offset = 0;
	for (const g of grants) {
		const mine = rows.slice(offset, offset + g.quantity);
		offset += g.quantity;
		ids.push(mine.map((row) => row._id));
		if (g.quantity > 0) {
			drops.push({
				itemId: g.itemId,
				quantity: g.quantity,
				serials: mine.map((row) => row.serial as number),
				steamId: g.owner.steamId,
				userId: g.owner.userId,
			});
		}
	}
	await recordDrops(drops, cause, session);
	// Shop gifts and staff grants show in the feed as gifts (#1061).
	if (origin && cause.feed !== false) {
		await recordGiftDrops(
			drops.map((drop) => ({ ...drop, origin })),
			session
		);
	}
	return ids;
}

/* ----------------------------------- end ---------------------------------- */

const endInput = (row: InventoryRowLean, end: ItemEnd) => ({
	actorId: end.actorId,
	event: end.event,
	fromUserId: row.userId,
	holderId: null,
	location: "gone" as const,
	ref: end.ref,
	row,
	rowLocation: "inventory" as const,
	via: end.via,
});

/**
 * Remove one row for good: the first match of `filter` (a conditional
 * delete, so only one of two racing requests wins). Null when nothing
 * matched; then nothing was written.
 */
export async function endCopy(
	filter: Record<string, unknown>,
	end: ItemEnd,
	session: ClientSession,
	sort?: Record<string, 1 | -1>
): Promise<InventoryRowLean | null> {
	const removed = await InventoryItemModel.findOneAndDelete(filter, {
		session,
		...(sort ? { sort } : {}),
	}).lean<InventoryRowLean>();
	if (!removed) {
		return null;
	}
	await recordItemEvents([endInput(removed, end)], session);
	return removed;
}

/**
 * Remove the rows of `ids` that `userId` still owns (and that match `extra`),
 * for good. Returns the removed ids.
 */
export async function endCopies(
	userId: Id,
	ids: readonly Id[],
	end: ItemEnd,
	session: ClientSession,
	extra: Record<string, unknown> = {}
): Promise<ObjectId[]> {
	const rows = await InventoryItemModel.find(
		{ ...extra, _id: { $in: ids }, userId },
		null,
		{ session }
	).lean<InventoryRowLean[]>();
	if (rows.length === 0) {
		return [];
	}
	const removedIds = rows.map((row) => row._id);
	await InventoryItemModel.deleteMany(
		{ ...extra, _id: { $in: removedIds }, userId },
		{ session }
	);
	await recordItemEvents(
		rows.map((row) => endInput(row, end)),
		session
	);
	return removedIds;
}

/**
 * Spend one unit of the first stack of `itemId` the user holds (old rows
 * with a quantity; new copies are quantity 1). The row ends, with a `used`
 * entry, when it is empty: units inside a stack are not tracked one by one.
 * False when the user has none.
 */
export async function spendFromStack(
	userId: Id,
	itemId: Id,
	end: ItemEnd,
	session: ClientSession
): Promise<boolean> {
	const stack = await InventoryItemModel.findOneAndUpdate(
		{ itemId, quantity: { $gte: 1 }, userId },
		{ $inc: { quantity: -1 } },
		{ returnDocument: "after", session }
	).lean<InventoryRowLean>();
	if (!stack) {
		return false;
	}
	if ((stack.quantity ?? 0) <= 0) {
		await endCopy({ _id: stack._id, quantity: { $lte: 0 } }, end, session);
	}
	return true;
}

/**
 * Lower the durability of a kept weapon `userId` owns to `durability`; a copy
 * already at or below it stays (no number yet is full). True when it changed.
 */
export async function wearDownCopy(
	rowId: Id,
	userId: Id,
	durability: number,
	session: ClientSession
): Promise<boolean> {
	const field = "weapon.durability";
	const above = [{ [field]: { $gt: durability } }, { [field]: null }];
	const filter = { $or: above, _id: rowId, userId, weapon: { $ne: null } };
	const res = await InventoryItemModel.updateOne(
		filter as Record<string, unknown>,
		{ $set: { [field]: durability } },
		{ session }
	);
	return res.modifiedCount > 0;
}

/* -------------------------------- hand over ------------------------------- */

/** Why a row changes hands in place. */
export interface HandOverHow {
	/** `traded` (trade offer, item-for-item listing) or `sold` (buy order). */
	event: "traded" | "sold";
	/** A gift trade (#1351): the copy carries the gift from now on. */
	origin?: StoredItemOrigin;
	/** Credits (cents) of a sale. */
	price?: number;
	ref: ItemRef;
	/** `listing`, `buy-order`… */
	via?: string;
}

/**
 * Give the row to another player in place (a trade, a sale to a buy order):
 * favourite and loadout slot are cleared, like before. `extra` adds
 * conditions the row must still meet (not favourited…). Null when `from` no
 * longer owns it (the caller aborts); otherwise the copy's serial.
 */
export async function handOver(
	rowId: Id,
	from: Id,
	to: { steamId?: string | null; userId: Id },
	how: HandOverHow,
	session: ClientSession,
	extra: Record<string, unknown> = {}
): Promise<number | null> {
	// A medal never changes hands (#769).
	const row = await InventoryItemModel.findOne(
		{ _id: rowId },
		{ itemId: 1 },
		{ session }
	).lean<{ itemId: ObjectId }>();
	if (row) {
		await assertNoMedals([row.itemId], session);
	}
	const before = await InventoryItemModel.findOneAndUpdate(
		{ ...extra, _id: rowId, userId: from },
		{
			$set: {
				favourite: false,
				loadoutSlot: null,
				...(how.origin ? { origin: how.origin } : {}),
				steamId: to.steamId ?? undefined,
				unseen: true,
				userId: to.userId,
			},
		},
		{ returnDocument: "before", session }
	).lean<InventoryRowLean>();
	if (!before) {
		return null;
	}
	const [serial] = await recordItemEvents(
		[
			{
				event: how.event,
				fromUserId: from,
				holderId: to.userId,
				location: "inventory",
				...(how.price === undefined ? {} : { price: how.price }),
				ref: how.ref,
				row: before,
				rowLocation: "inventory",
				toUserId: to.userId,
				...(how.via ? { via: how.via } : {}),
			},
		],
		session
	);
	if (!before.serial) {
		// Adopted on this move: the row carries its new serial from now on.
		await InventoryItemModel.updateOne(
			{ _id: before._id },
			{ $set: { serial } },
			{ session }
		);
	}
	return serial ?? null;
}

/* --------------------------------- market --------------------------------- */

/** What a listing keeps of the row it replaced (`MarketListing.snapshot`). */
export type ListingSnapshot = Record<string, unknown>;

/**
 * Take the first row matching `filter` out of the inventory for a market
 * listing. The snapshot (every per-copy field, the serial included) goes on
 * the listing and comes back through `moveFromMarket`. Null when nothing
 * matched.
 */
export async function moveToMarket(
	filter: Record<string, unknown>,
	listing: { id: Id; price: number },
	session: ClientSession
): Promise<{ row: InventoryRowLean; snapshot: ListingSnapshot } | null> {
	// A medal is never listed (#769).
	const first = await InventoryItemModel.findOne(
		filter,
		{ itemId: 1 },
		{
			session,
		}
	).lean<{ itemId: ObjectId }>();
	if (first) {
		await assertNoMedals([first.itemId], session);
	}
	const removed = await InventoryItemModel.findOneAndDelete(filter, {
		session,
	}).lean<InventoryRowLean>();
	if (!removed) {
		return null;
	}
	const [serial] = await recordItemEvents(
		[
			{
				event: "listed",
				fromUserId: removed.userId,
				holderId: removed.userId,
				location: "market",
				price: listing.price,
				ref: { id: listing.id, type: "MarketListing" },
				row: removed,
				rowLocation: "inventory",
				via: "listing",
			},
		],
		session
	);
	// Everything but the identity of the row and its owner stays with the copy.
	const {
		_id,
		userId,
		steamId,
		itemId,
		createdAt,
		unseen,
		updatedAt,
		__v,
		...rest
	} = removed as unknown as Record<string, unknown>;
	return {
		row: removed,
		snapshot: { ...rest, inventoryItemId: String(_id), serial },
	};
}

export interface ListingForReturn {
	_id: ObjectId;
	/** Absent or null on listings of the legacy import (no listing date). */
	createdAt?: Date | null;
	itemId: ObjectId;
	price: number;
	sellerId: ObjectId;
	snapshot?: ListingSnapshot | null;
}

/**
 * Re-create the inventory row of a listing for the buyer (`sold`, with the
 * price) or the seller (`unlisted`), carrying the snapshot's per-copy data.
 * The caller has already moved the listing out of `active` (its guard).
 */
export async function moveFromMarket(
	listing: ListingForReturn,
	to: { steamId: string | null; userId: Id },
	event: "sold" | "unlisted",
	session: ClientSession
): Promise<ObjectId> {
	const snap = listing.snapshot ?? {};
	const carried = pickCopyData(snap, ITEM_COPY_FIELDS);
	// A copy listed before item levels gets its one roll on the way back (#851).
	const [level] = await missingLevels(
		[{ itemId: listing.itemId, level: snap.level }],
		session
	);
	const _id = new mongoose.Types.ObjectId();
	const sold = event === "sold";
	const [serial] = await recordItemEvents(
		[
			{
				event,
				...(sold ? { fromUserId: listing.sellerId } : {}),
				holderId: to.userId,
				location: "inventory",
				...(sold ? { price: listing.price } : {}),
				ref: { id: listing._id, type: "MarketListing" },
				row: {
					_id,
					// A listing older than the log is adopted as of its listing date.
					createdAt: listing.createdAt ?? null,
					itemId: listing.itemId,
					quantity: typeof snap.quantity === "number" ? snap.quantity : 1,
					serial: typeof snap.serial === "number" ? snap.serial : null,
					userId: listing.sellerId,
				},
				rowLocation: "market",
				...(sold ? { toUserId: to.userId } : {}),
				via: "listing",
			},
		],
		session
	);
	await InventoryItemModel.create(
		[
			{
				_id,
				favourite: false,
				itemId: listing.itemId,
				loadoutSlot: null,
				quantity: 1,
				...carried,
				...(level === undefined ? {} : { level }),
				serial,
				steamId: to.steamId ?? undefined,
				...(sold ? { unseen: true } : {}),
				userId: to.userId,
			},
		],
		{ session }
	);
	return _id;
}
