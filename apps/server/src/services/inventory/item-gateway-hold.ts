// The item gateway for held copies (see ./item-gateway.ts). What a game, a mystery box or a book
// (./item-gateway-book.ts) holds is a locked BankItem row in nobody's inventory. Every move writes
// its history in its transaction. The players' bank was retired on 3 Dec 2026, but the collection
// keeps the name `bank`: finished rounds and the legacy import point at its rows.
//   holdFromInventory   locked     (inventory row -> held row)
//   reholdItems         locked     (another holder: lottery rollover)
//   returnHeld          unlocked   (held row -> the owner's inventory)
//   awardHeld           won | sold (held row -> the winner's inventory)
//   returnBanked        unbanked   (a row left in the old bank -> inventory)
import {
	BANK_COPY_FIELDS,
	BankItemModel,
	InventoryItemModel,
	mongoose,
} from "@hype/db";

import { assertCopiesMayLeave } from "../market/item-hold";
import { holdMove } from "../market/tradable";
import { itemsArrived } from "./arrivals";
import { isBroken, NOT_BROKEN } from "./broken";
import { recordGiftDrops } from "./item-drops";
import { type InventoryRowLean, pickCopyData } from "./item-gateway";
import {
	type ItemEventInput,
	recordItemEvents,
	type TrackedRow,
} from "./item-history";
import { originOfHold, type StoredItemOrigin } from "./item-origin";
import { missingLevels } from "./levels";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;
type Id = string | ObjectId;

/** What holds a copy, e.g. `{ refType: "Coinflip", refId }`. */
export interface HoldRef {
	refId: Id;
	refType: string;
}

export interface HeldRowLean {
	_id: ObjectId;
	depositedAt?: Date;
	/** Only a copy in a collection book brings these two (#1821). */
	favourite?: boolean | null;
	heldUntil?: Date | null;
	itemId: ObjectId;
	level?: number | null;
	origin?: StoredItemOrigin | null;
	paidPrice?: number | null;
	serial?: number | null;
	sourceInventoryItemId?: ObjectId | null;
	steamId?: string | null;
	userId: ObjectId;
}

const oid = (id: Id): ObjectId => new mongoose.Types.ObjectId(String(id));

const tracked = (row: HeldRowLean): TrackedRow => ({
	_id: row._id,
	createdAt: row.depositedAt ?? null,
	itemId: row.itemId,
	serial: row.serial ?? null,
	userId: row.userId,
});

/** `coinflip`, `giveaway`, `mysterybox`… from the holder's type. */
const viaOf = (ref: HoldRef): string => ref.refType.toLowerCase();

const refOf = (ref: HoldRef) => ({ id: ref.refId, type: ref.refType });

export const holdFilter = (ref: HoldRef) => ({
	deleted: false,
	locked: true,
	"lockRef.refId": oid(ref.refId),
	"lockRef.refType": ref.refType,
});

/** Only some of the rows a holder has (a mystery box names its rows and seller). */
export interface HoldScope {
	ids?: readonly Id[];
	userId?: Id;
}

const scopeFilter = (scope: HoldScope | undefined) => ({
	...(scope?.ids ? { _id: { $in: scope.ids.map(oid) } } : {}),
	...(scope?.userId ? { userId: oid(scope.userId) } : {}),
});

/* ------------------------------ into the hold ----------------------------- */

/** A copy `holdFromInventory` took, in the order of the ids it was given. */
export interface HeldCopy {
	/** The held row: what the game stores and what releases it. */
	_id: ObjectId;
	itemId: ObjectId;
}

/**
 * Take the user's inventory rows `ids` (distinct) out of the inventory and
 * hold them for `ref`, all or nothing. An old stack (quantity above 1) gives
 * one unit: the stack stays, one lower, and the unit becomes a copy of its
 * own. Null when a row is not theirs any more, is a favourite or is a broken
 * weapon (the caller aborts): those never leave the inventory.
 */
export async function holdFromInventory(
	userId: Id,
	ids: readonly string[],
	ref: HoldRef,
	session: ClientSession
): Promise<HeldCopy[] | null> {
	const owner = oid(userId);
	const found = await InventoryItemModel.find(
		{ _id: { $in: ids }, userId: owner },
		null,
		{ session }
	).lean<InventoryRowLean[]>();
	// An empty stack (quantity 0) is no copy.
	if (
		found.length !== ids.length ||
		found.some(
			(row) => (row.quantity ?? 1) < 1 || row.favourite || isBroken(row)
		)
	) {
		return null;
	}
	// Medals (#769), items that may not leave their owner (#530), holds (#483).
	const how = { actorId: owner, move: holdMove(ref.refType), ownerId: owner };
	await assertCopiesMayLeave(found, how, session);
	const byId = new Map(found.map((row) => [String(row._id), row]));
	const rows = ids.flatMap((id) => {
		const row = byId.get(String(id));
		return row ? [row] : [];
	});
	const isStack = (row: InventoryRowLean) => (row.quantity ?? 1) > 1;
	const whole = rows.filter((row) => !isStack(row)).map((row) => row._id);
	const stacks = rows.filter(isStack).map((row) => row._id);
	if (whole.length > 0) {
		const del = await InventoryItemModel.deleteMany(
			// Not a stack by now (an imported row may have no quantity at all).
			{
				_id: { $in: whole },
				favourite: { $ne: true },
				quantity: { $not: { $gte: 2 } },
				userId: owner,
				...NOT_BROKEN,
			},
			{ session }
		);
		if (del.deletedCount !== whole.length) {
			return null;
		}
	}
	if (stacks.length > 0) {
		const dec = await InventoryItemModel.updateMany(
			{
				_id: { $in: stacks },
				favourite: { $ne: true },
				quantity: { $gte: 2 },
				userId: owner,
			},
			{ $inc: { quantity: -1 } },
			{ session }
		);
		if (dec.modifiedCount !== stacks.length) {
			return null;
		}
	}
	const serials = await recordItemEvents(
		rows.map((row) => ({
			event: "locked" as const,
			holderId: owner,
			location: "bank" as const,
			ref: refOf(ref),
			// A unit of a stack is a new copy: no serial yet, a quantity of one.
			row: isStack(row) ? { ...row, quantity: 1, serial: null } : row,
			rowLocation: "inventory" as const,
			via: viaOf(ref),
		})),
		session
	);
	const now = new Date();
	const held = await BankItemModel.insertMany(
		rows.map((row, i) => ({
			depositedAt: now,
			itemId: row.itemId,
			...pickCopyData(row, BANK_COPY_FIELDS),
			locked: true,
			lockRef: { refId: oid(ref.refId), refType: ref.refType },
			serial: serials[i],
			// The stack keeps its row; only a whole row gives its id back later.
			...(isStack(row)
				? {}
				: {
						sourceInventoryItemId: row._id,
						sourceInventoryLegacyId:
							typeof row.legacyId === "number" ? row.legacyId : undefined,
					}),
			steamId: row.steamId ?? undefined,
			userId: owner,
		})),
		{ session }
	);
	return held.map((row, i) => ({
		_id: row._id,
		itemId: (rows[i] as InventoryRowLean).itemId,
	}));
}

/** A held row older than the log was adopted by this step: it carries its serial on. */
async function adoptSerials(
	rows: readonly HeldRowLean[],
	serials: Awaited<ReturnType<typeof recordItemEvents>>,
	session: ClientSession
): Promise<void> {
	const adopted = rows.flatMap((row, i) =>
		row.serial
			? []
			: [
					{
						updateOne: {
							filter: { _id: row._id },
							update: { $set: { serial: serials[i] } },
						},
					},
				]
	);
	if (adopted.length > 0) {
		await BankItemModel.bulkWrite(adopted, { session });
	}
}

/** Point the hold of `ids` from one holder to another (lottery rollover). Returns the count. */
export async function reholdItems(
	ids: readonly Id[],
	from: HoldRef,
	to: HoldRef,
	session: ClientSession
): Promise<number> {
	const filter = { ...holdFilter(from), _id: { $in: ids.map(oid) } };
	const rows = await BankItemModel.find(filter, null, {
		session,
	}).lean<HeldRowLean[]>();
	if (rows.length === 0) {
		return 0;
	}
	const res = await BankItemModel.updateMany(
		filter,
		{ $set: { lockRef: { refId: oid(to.refId), refType: to.refType } } },
		{ session }
	);
	const serials = await recordItemEvents(
		rows.map((row) => ({
			event: "locked" as const,
			holderId: row.userId,
			location: "bank" as const,
			ref: refOf(to),
			row: tracked(row),
			rowLocation: "bank" as const,
			via: viaOf(to),
		})),
		session
	);
	await adoptSerials(rows, serials, session);
	return res.modifiedCount;
}

/* ----------------------------- out of the hold ---------------------------- */

interface Receiver {
	steamId?: string | null;
	userId: Id;
}

/** A row `leaveHold` moved: its new inventory row and the owner it had. */
export interface ReleasedCopy {
	/** The owner before the move. */
	fromUserId: ObjectId;
	/** The new inventory row. */
	inventoryId: ObjectId;
	itemId: ObjectId;
}

/**
 * Close the held rows matching `filter` and put each copy into an inventory:
 * its own owner's, or `to`'s. `entry` writes the history of one row. The
 * copy gets the inventory row id it had before the hold when it goes back to
 * its owner and that id is free. Rows a racing request took are left out, so
 * a copy is never made twice. `origin` marks a copy given on this move (a
 * giveaway prize, #1053); otherwise the copy keeps the origin it had.
 */
export async function leaveHold(
	filter: Record<string, unknown>,
	to: Receiver | null,
	entry: (
		row: HeldRowLean
	) => Omit<ItemEventInput, "location" | "row" | "rowLocation">,
	session: ClientSession,
	origin?: (row: HeldRowLean, at: Date) => StoredItemOrigin | null
): Promise<ReleasedCopy[]> {
	const rows = await BankItemModel.find({ ...filter, deleted: false }, null, {
		session,
	}).lean<HeldRowLean[]>();
	if (rows.length === 0) {
		return [];
	}
	const now = new Date();
	const closed = await BankItemModel.updateMany(
		{ ...filter, _id: { $in: rows.map((r) => r._id) }, deleted: false },
		{
			$set: {
				deleted: true,
				locked: false,
				withdrawnAt: now,
				...(to
					? { steamId: to.steamId ?? undefined, userId: oid(to.userId) }
					: {}),
			},
			$unset: { lockRef: 1 },
		},
		{ session }
	);
	if (closed.modifiedCount !== rows.length) {
		// Inside a transaction this cannot differ; never make a copy on a guess.
		throw new Error("item gateway: a held row changed while it was released");
	}
	const serials = await recordItemEvents(
		rows.map((row) => ({
			...entry(row),
			location: "inventory" as const,
			row: tracked(row),
			rowLocation: "bank" as const,
		})),
		session
	);
	await adoptSerials(rows, serials, session);
	const sourceIds = rows.flatMap((r) =>
		r.sourceInventoryItemId ? [r.sourceInventoryItemId] : []
	);
	const taken = new Set(
		sourceIds.length > 0
			? (
					await InventoryItemModel.find(
						{ _id: { $in: sourceIds } },
						{ _id: 1 },
						{ session }
					).lean()
				).map((d) => String(d._id))
			: []
	);
	const givens = rows.map((row) => origin?.(row, now) ?? null);
	const levels = await missingLevels(rows, session);
	const docs = rows.map((row, i) => {
		const sameOwner = !to || String(to.userId) === String(row.userId);
		const source = row.sourceInventoryItemId;
		const reuse = sameOwner && source && !taken.has(String(source));
		if (reuse) {
			// Two held rows of one source (never expected) must not share an id.
			taken.add(String(source));
		}
		return {
			_id: reuse ? source : new mongoose.Types.ObjectId(),
			favourite: Boolean(sameOwner && row.favourite),
			...(row.heldUntil ? { heldUntil: row.heldUntil } : {}),
			itemId: row.itemId,
			loadoutSlot: null,
			...pickCopyData(row, BANK_COPY_FIELDS),
			...(givens[i] ? { origin: givens[i] } : {}),
			...(levels[i] === undefined ? {} : { level: levels[i] }),
			quantity: 1,
			serial: serials[i],
			steamId: (to ? to.steamId : row.steamId) ?? undefined,
			...(sameOwner ? {} : { unseen: true }),
			userId: to ? oid(to.userId) : row.userId,
		};
	});
	await InventoryItemModel.insertMany(docs, { session });
	const received = docs.filter((doc) => "unseen" in doc);
	await itemsArrived(received, session);
	// A giveaway prize shows in the drops feed as a gift (#1061).
	await recordGiftDrops(
		docs.flatMap((doc, i) => {
			const given = givens[i];
			return given
				? [
						{
							itemId: doc.itemId,
							origin: given,
							quantity: 1,
							serials: serials.slice(i, i + 1),
							steamId: doc.steamId,
							userId: doc.userId,
						},
					]
				: [];
		}),
		session
	);
	return rows.map((row, i) => ({
		fromUserId: row.userId,
		inventoryId: (docs[i] as { _id: ObjectId })._id,
		itemId: row.itemId,
	}));
}

/**
 * Give the rows held by `ref` back to their owners' inventories (a cancelled
 * game, a withdrawn box). Returns the count.
 */
export async function returnHeld(
	ref: HoldRef,
	session: ClientSession,
	scope?: HoldScope
): Promise<number> {
	const moved = await leaveHold(
		{ ...holdFilter(ref), ...scopeFilter(scope) },
		null,
		(row) => ({
			event: "unlocked",
			holderId: row.userId,
			ref: refOf(ref),
			via: viaOf(ref),
		}),
		session
	);
	return moved.length;
}

/**
 * Hand the rows held by `ref` to `winner`'s inventory: `won` for a game or
 * giveaway, `sold` for a mystery box (the box has one price for all its
 * items, so an entry carries none). A row the winner staked is just
 * `unlocked`. A giveaway's prize is marked on the copy as given by its host
 * (#1053). Returns the moved copies.
 */
export function awardHeld(
	ref: HoldRef,
	winner: Receiver,
	session: ClientSession,
	how: { event: "won" | "sold"; scope?: HoldScope; via?: string } = {
		event: "won",
	}
): Promise<ReleasedCopy[]> {
	return leaveHold(
		{ ...holdFilter(ref), ...scopeFilter(how.scope) },
		winner,
		(row) => {
			const same = String(row.userId) === String(winner.userId);
			return {
				event: same ? "unlocked" : how.event,
				...(same ? {} : { fromUserId: row.userId, toUserId: winner.userId }),
				holderId: winner.userId,
				ref: refOf(ref),
				via: how.via ?? viaOf(ref),
			};
		},
		session,
		(row, at) =>
			String(row.userId) === String(winner.userId)
				? null
				: originOfHold(ref.refType, row.userId, at)
	);
}

/** `via` of the entry that moved a banked copy back when the bank was retired. */
export const BANK_RETIRED_VIA = "bank-retired";

/** Ids of rows still lying in the old bank (not held by anything), oldest first. */
export async function bankedRowIds(limit: number): Promise<ObjectId[]> {
	const rows = await BankItemModel.find(
		{ deleted: false, locked: false },
		{ _id: 1 }
	)
		.sort({ _id: 1 })
		.limit(limit)
		.lean<{ _id: ObjectId }[]>();
	return rows.map((row) => row._id);
}

/**
 * Move rows that lie in the old bank (not held by anything) back to their
 * owners' inventories. Returns the count.
 */
export async function returnBanked(
	ids: readonly Id[],
	session: ClientSession
): Promise<number> {
	const moved = await leaveHold(
		{ _id: { $in: ids.map(oid) }, locked: false },
		null,
		(row) => ({
			event: "unbanked",
			holderId: row.userId,
			via: BANK_RETIRED_VIA,
		}),
		session
	);
	return moved.length;
}
