// Write side of the item ownership history: THE one place that appends to
// ItemHistory. The item gateway (./item-gateway.ts, ./item-gateway-hold.ts)
// calls it inside the transaction that moves the copy, so a movement and its
// entry commit or roll back together. Nothing here, or anywhere, updates or
// deletes an entry (the model refuses it).
//
// Identity: every inventory row is one copy with a permanent `serial`, a
// running number. A row that predates the log (no serial yet) is adopted on
// its first move: it gets a serial and a first entry marked
// `recorded: false` ("earlier history was not recorded"), then the movement
// itself. A row that is an old stack (quantity above 1) is followed as one
// row; a unit that is used, sold back or deleted out of it is adopted as a
// copy of its own (./item-gateway-unit.ts).
import { BRED_VIA } from "@hype/contracts/item-history";
import type { ItemGiftVia } from "@hype/contracts/item-origin";
import type { ItemActivity, ItemSource } from "@hype/contracts/item-source";
import {
	ITEM_SERIAL_COUNTER,
	ItemCounterModel,
	type ItemHistoryEvent,
	type ItemHistoryLocation,
	ItemHistoryModel,
	type ItemHistoryOrigin,
	mongoose,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { itemsArrived } from "./arrivals";
import { ensureItemCounter } from "./item-counter";
import { causeSource } from "./item-earned";
import { sortSpec } from "./sort";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;
type Id = string | ObjectId;

export interface ItemRef {
	id: Id;
	type: string;
}

/** The game server a grant came from (drops feed). */
export interface CauseServer {
	id: Id;
	map: string;
	name: string;
}

/** Why a copy exists. Required by every creation. */
export interface ItemCause {
	/**
	 * What the player was doing (`contract`, `card-set`…). Every kind has its
	 * wording in @hype/contracts/item-source: a new one does not compile
	 * without it.
	 */
	activity?: ItemActivity;
	/** Staff member of a staff grant, or the giver of a gift. */
	actorId?: Id;
	/** The same with its name, level or number, when the caller knows them. */
	earned?: ItemSource;
	/** False keeps the copies off the public drops feed (titles, #945). */
	feed?: boolean;
	/** How a gift (`origin: "gift"`) was given; a shop gift when absent (#1106). */
	giftVia?: ItemGiftVia;
	/**
	 * False for a copy that everyone who took part gets: it is on the drops
	 * feed, but no news for the activity feed, the guild's log or the chat
	 * line on all servers (#1796).
	 */
	news?: boolean;
	origin: ItemHistoryOrigin;
	/** The order, game event, chest row… that caused it. */
	ref?: ItemRef;
	/**
	 * The game server that prints a find that did not happen there (an opening
	 * by itself, #7055): the chat line on all servers skips it.
	 */
	saidOn?: Id | null;
	/** Set by game events; null or absent for the website. */
	server?: CauseServer | null;
	/** The chest, bundle or fragment the copy came out of. */
	sourceItemId?: Id;
}

/** How a copy ended. Required by every removal. */
export interface ItemEnd {
	/** Staff member of a staff removal. */
	actorId?: Id;
	/** `revoked`: the site took back what a role or a result gave (titles, #945; Hunt Cards, #2027). */
	event: "used" | "destroyed" | "revoked";
	ref?: ItemRef;
	/** `opened`, `applied`, `collection`, `craft`, `in-game`, `shop-sell`, `deleted`, `refund`, `tickets`, `hunt-drop`, `hunt-return`; `worn-out` only before #1599 kept broken weapons. */
	via: string;
}

/** An inventory row or a held copy's row as the history needs it. */
export interface TrackedRow {
	_id: Id;
	createdAt?: Date | null;
	itemId: Id;
	quantity?: number | null;
	serial?: number | null;
	/** Owner of the row before the event. */
	userId: Id;
}

export interface ItemEventInput {
	actorId?: Id;
	at?: Date;
	event: Exclude<ItemHistoryEvent, "created">;
	fromUserId?: Id | null;
	/** Owner after the event; null once the copy is gone. */
	holderId: Id | null;
	/** Where the copy is after the event. */
	location: ItemHistoryLocation;
	/** A private gift: the entry is kept off the drops feed and its backfill (#1061). */
	offFeed?: boolean;
	price?: number;
	ref?: ItemRef;
	/** The row that held the copy, and where that row was (for adoption). */
	row: TrackedRow;
	rowLocation: Exclude<ItemHistoryLocation, "gone">;
	toUserId?: Id | null;
	via?: string;
}

const oid = (id: Id): ObjectId =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

/**
 * The next `count` serials. Deliberately OUTSIDE any transaction (the native
 * collection never joins a session): one atomic `$inc`, so concurrent grants
 * never conflict on the counter. A transaction that rolls back or retries
 * leaves its numbers unused: a serial is never handed out twice. The first
 * call of a process makes sure the counter exists at its legacy baseline
 * (./item-counter.ts), so the numbering continues the old site's item ids.
 *
 * The bump does not wait for the disk itself (#1467, up to 1.7 s for every
 * chest): the items that carry the numbers are saved after it, and the
 * database never keeps a later write without the earlier ones. A crash that
 * loses the bump has lost those items too.
 */
export async function reserveSerials(count: number): Promise<number[]> {
	if (count <= 0) {
		return [];
	}
	await ensureItemCounter();
	const counters = ItemCounterModel.collection as unknown as {
		findOneAndUpdate: (
			filter: { _id: string },
			update: { $inc: { seq: number } },
			options: {
				returnDocument: "after";
				session: undefined;
				upsert: true;
				writeConcern: { j: false; w: 1 };
			}
		) => Promise<unknown>;
	};
	// `session: undefined` is explicit: it keeps the call out of an ambient
	// (game event) transaction too.
	const bump = () =>
		counters.findOneAndUpdate(
			{ _id: ITEM_SERIAL_COUNTER },
			{ $inc: { seq: count } },
			{
				returnDocument: "after",
				session: undefined,
				upsert: true,
				writeConcern: { j: false, w: 1 },
			}
		);
	let result: unknown;
	try {
		result = await bump();
	} catch (error) {
		// Two first-ever upserts raced: the document exists now.
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
		result = await bump();
	}
	const doc = result as { seq?: number; value?: { seq?: number } } | null;
	const top = doc?.seq ?? doc?.value?.seq;
	if (!(typeof top === "number" && Number.isSafeInteger(top) && top >= count)) {
		throw new Error("item history: serial counter returned no number");
	}
	return Array.from({ length: count }, (_, i) => top - count + 1 + i);
}

/** Highest `seq` written so far per serial (absent: no entry yet). */
async function lastSeqs(
	serials: number[],
	session: ClientSession
): Promise<Map<number, number>> {
	if (serials.length === 0) {
		return new Map();
	}
	const rows = await ItemHistoryModel.aggregate<{ _id: number; seq: number }>([
		{ $match: { serial: { $in: serials } } },
		{ $sort: sortSpec(["serial", 1], ["seq", -1]) },
		{ $group: { _id: "$serial", seq: { $first: "$seq" } } },
	]).session(session);
	return new Map(rows.map((r) => [r._id, r.seq]));
}

const refFields = (ref: ItemRef | undefined) =>
	ref ? { refId: String(ref.id), refType: ref.type } : {};

const stackFields = (quantity: number | null | undefined) =>
	typeof quantity === "number" && quantity !== 1 ? { quantity } : {};

/** Distinct players of an entry, for the one "player's history" index. */
function playersOf(...ids: (Id | null | undefined)[]): ObjectId[] {
	const seen = new Map<string, ObjectId>();
	for (const id of ids) {
		if (id) {
			seen.set(String(id), oid(id));
		}
	}
	return [...seen.values()];
}

/** When a row without `createdAt` (legacy import) was first seen: its _id's time. */
const firstSeen = (row: TrackedRow): Date =>
	row.createdAt ?? oid(row._id).getTimestamp();

export interface CreatedRow {
	_id: Id;
	itemId: Id;
	quantity?: number | null;
	serial: number;
	userId: Id;
}

/** How a copy came to exist, where its origin does not say it all. */
function viaOfCreation({ activity, giftVia, origin }: ItemCause) {
	if (origin === "gift") {
		return giftVia;
	}
	return activity === "pet-breeding" ? BRED_VIA : undefined;
}

/** First entries of freshly created rows (their serials came from `reserveSerials`). */
export async function recordCreated(
	rows: readonly CreatedRow[],
	cause: ItemCause,
	session: ClientSession,
	at: Date = new Date()
): Promise<void> {
	if (rows.length === 0) {
		return;
	}
	const earned = causeSource(cause);
	const via = viaOfCreation(cause);
	await ItemHistoryModel.insertMany(
		rows.map((row) => ({
			...(cause.actorId ? { actorId: oid(cause.actorId) } : {}),
			at,
			...(earned ? { earned } : {}),
			event: "created" as const,
			holderId: oid(row.userId),
			itemId: oid(row.itemId),
			location: "inventory" as const,
			// A private shop gift (#1061): the drops backfill skips the entry.
			...(cause.origin === "gift" && cause.feed === false
				? { offFeed: true }
				: {}),
			origin: cause.origin,
			...stackFields(row.quantity),
			...refFields(cause.ref),
			rowId: oid(row._id),
			seq: 0,
			serial: row.serial,
			...(cause.sourceItemId ? { sourceItemId: oid(cause.sourceItemId) } : {}),
			toUserId: oid(row.userId),
			userIds: playersOf(row.userId, cause.actorId),
			...(via ? { via } : {}),
		})),
		{ session }
	);
	await itemsArrived(rows, session);
}

/**
 * The copies that came to their new owner: a trade, a sale, or a present of
 * someone else that was unwrapped. Those out of a hold get their row later
 * (./item-gateway-hold.ts); what comes back to its owner is no arrival.
 */
const arrivalsOf = (inputs: readonly ItemEventInput[]) =>
	inputs
		.filter(
			({ event, fromUserId, location, rowLocation }) =>
				location === "inventory" &&
				rowLocation !== "bank" &&
				(event === "traded" ||
					event === "sold" ||
					(event === "unwrapped" && Boolean(fromUserId)))
		)
		.map(({ holderId, row }) => ({
			_id: row._id,
			itemId: row.itemId,
			userId: holderId,
		}));

/** The entry that adopts a row older than the log. */
const adoptionEntry = (input: ItemEventInput, serial: number) => ({
	at: firstSeen(input.row),
	event: "created" as const,
	holderId: oid(input.row.userId),
	itemId: oid(input.row.itemId),
	location: input.rowLocation,
	origin: "unknown" as const,
	...stackFields(input.row.quantity),
	recorded: false,
	rowId: oid(input.row._id),
	seq: 0,
	serial,
	toUserId: oid(input.row.userId),
	userIds: playersOf(input.row.userId),
});

const eventEntry = (
	input: ItemEventInput,
	serial: number,
	seq: number,
	now: Date
) => ({
	...(input.actorId ? { actorId: oid(input.actorId) } : {}),
	at: input.at ?? now,
	event: input.event,
	...(input.fromUserId ? { fromUserId: oid(input.fromUserId) } : {}),
	holderId: input.holderId ? oid(input.holderId) : null,
	itemId: oid(input.row.itemId),
	location: input.location,
	...(input.offFeed ? { offFeed: true } : {}),
	...(typeof input.price === "number" ? { price: input.price } : {}),
	...stackFields(input.row.quantity),
	...refFields(input.ref),
	rowId: oid(input.row._id),
	seq,
	serial,
	...(input.toUserId ? { toUserId: oid(input.toUserId) } : {}),
	userIds: playersOf(
		input.fromUserId,
		input.toUserId,
		input.holderId,
		input.actorId
	),
	...(input.via ? { via: input.via } : {}),
});

/**
 * Append one entry per input, in order, inside the caller's transaction.
 * Returns the serial of each input's row: the one it had, or the one it was
 * adopted with (the gateway writes it onto the row, snapshot or held row
 * that carries the copy on).
 */
export async function recordItemEvents(
	inputs: readonly ItemEventInput[],
	session: ClientSession
): Promise<number[]> {
	if (inputs.length === 0) {
		return [];
	}
	const adopted = await reserveSerials(
		inputs.filter((input) => !input.row.serial).length
	);
	const known = inputs.flatMap((input) =>
		input.row.serial ? [input.row.serial] : []
	);
	const seqs = await lastSeqs([...new Set(known)], session);
	const now = new Date();
	const serials: number[] = [];
	const docs: Record<string, unknown>[] = [];
	for (const input of inputs) {
		let serial = input.row.serial ?? 0;
		if (!serial) {
			serial = adopted.shift() as number;
			docs.push(adoptionEntry(input, serial));
			seqs.set(serial, 0);
		}
		const seq = (seqs.get(serial) ?? -1) + 1;
		seqs.set(serial, seq);
		docs.push(eventEntry(input, serial, seq, now));
		serials.push(serial);
	}
	await ItemHistoryModel.insertMany(docs, { session });
	await itemsArrived(arrivalsOf(inputs), session);
	return serials;
}

/** Something that happened before the log and is known with certainty (backfill). */
export interface PastStep {
	at: Date;
	event: "sold" | "traded";
	fromUserId: Id;
	price?: number;
	ref?: ItemRef;
	toUserId: Id;
	via?: string;
}

export interface AdoptionInput {
	row: TrackedRow;
	rowLocation: Exclude<ItemHistoryLocation, "gone">;
	/** In time order; the last one must end at the row's current owner. */
	steps?: readonly PastStep[];
}

/**
 * Adopt rows older than the log without moving them (the backfill): a serial
 * each and a first entry marked `recorded: false`, then the past steps that
 * could be matched with certainty. Returns the serials in input order.
 */
export async function recordAdoptions(
	inputs: readonly AdoptionInput[],
	session: ClientSession
): Promise<number[]> {
	if (inputs.length === 0) {
		return [];
	}
	const serials = await reserveSerials(inputs.length);
	const docs: Record<string, unknown>[] = [];
	for (const [index, input] of inputs.entries()) {
		const serial = serials[index] as number;
		const steps = input.steps ?? [];
		const [first] = steps;
		const seen = firstSeen(input.row);
		docs.push({
			at: first && first.at < seen ? first.at : seen,
			event: "created",
			holderId: oid(first?.fromUserId ?? input.row.userId),
			itemId: oid(input.row.itemId),
			location: first ? "inventory" : input.rowLocation,
			origin: "unknown",
			...stackFields(input.row.quantity),
			recorded: false,
			rowId: oid(input.row._id),
			seq: 0,
			serial,
			toUserId: oid(first?.fromUserId ?? input.row.userId),
			userIds: playersOf(first?.fromUserId ?? input.row.userId),
		});
		for (const [i, step] of steps.entries()) {
			docs.push({
				at: step.at,
				event: step.event,
				fromUserId: oid(step.fromUserId),
				holderId: oid(step.toUserId),
				itemId: oid(input.row.itemId),
				location: "inventory",
				...(typeof step.price === "number" ? { price: step.price } : {}),
				...stackFields(input.row.quantity),
				...refFields(step.ref),
				rowId: oid(input.row._id),
				seq: i + 1,
				serial,
				toUserId: oid(step.toUserId),
				userIds: playersOf(step.fromUserId, step.toUserId),
				...(step.via ? { via: step.via } : {}),
			});
		}
	}
	await ItemHistoryModel.insertMany(docs, { session });
	return serials;
}
