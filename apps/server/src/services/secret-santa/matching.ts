// Rolling matching. A player joins by putting a gift in and waits. As soon
// as two or more players are waiting they are shuffled into a new cycle
// (each gives to the next), after every new gift and once a minute. A pair,
// once made, never changes, except in the final run when joining closes:
// a lone player still waiting is slotted into an existing cycle (A gave to B,
// now A gives to them and they give to B), or gets their gift back when
// there is no place in one.
//
// Two players of whom one blocked the other never give to each other (#4424):
// who fits nowhere in a new cycle keeps waiting for the next one.
import {
	SecretSantaEntryModel,
	SecretSantaEventModel,
	SecretSantaParcelModel,
} from "@hype/db";
import { generateServerSeed, rollInt } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";

import { blockedEitherWay, blocksAmong } from "../social/block-checks";
import {
	type EntryDoc,
	type EventDoc,
	type ObjectId,
	type ParcelDoc,
	type Session,
	santaNotify,
	utcLabel,
} from "./common";
import { returnParcel } from "./parcels";

/**
 * Fisher-Yates over the ids in ascending order; swap `i` uses
 * rollInt(seed, "secret-santa:<year>", i, i + 1) (HMAC-SHA256, lib/fair).
 * Same seed, same players: same cycle.
 */
export function buildCycle(
	userIds: string[],
	seed: string,
	year: number
): string[] {
	const order = [...new Set(userIds)].sort();
	const label = `secret-santa:${year}`;
	for (let i = order.length - 1; i > 0; i -= 1) {
		const j = rollInt(seed, label, i, i + 1);
		[order[i], order[j]] = [order[j] as string, order[i] as string];
	}
	return order;
}

export interface Pair {
	recipient: string;
	santa: string;
}

/** Each player gives to the next one in the cycle (the last to the first). */
export function cyclePairs(order: string[]): Pair[] {
	if (order.length < 2) {
		return [];
	}
	return order.map((santa, i) => ({
		recipient: order[(i + 1) % order.length] as string,
		santa,
	}));
}

/** For each player with a block, whom they may not give to or get from. */
export type Apart = ReadonlyMap<string, ReadonlySet<string>>;

/** Shuffles tried before a player is left out; few blocks need one or two. */
const SHUFFLES = 200;

/**
 * A cycle in which nobody is next to a player they are kept apart from. When
 * no shuffle gives one, the player with the most blocks stays out and the
 * others are tried again. Empty when no two players fit.
 */
export function cycleApart(
	userIds: string[],
	year: number,
	apart: Apart
): string[] {
	let ids = userIds;
	while (ids.length > 1) {
		for (let i = 0; i < SHUFFLES; i += 1) {
			const order = buildCycle(ids, generateServerSeed(), year);
			const fits = cyclePairs(order).every(
				({ recipient, santa }) => !apart.get(santa)?.has(recipient)
			);
			if (fits) {
				return order;
			}
		}
		const blocks = (id: string) =>
			ids.filter((other) => apart.get(id)?.has(other)).length;
		const out = ids.reduce((a, b) => (blocks(b) > blocks(a) ? b : a));
		ids = ids.filter((id) => id !== out);
	}
	return [];
}

type Waiting = Pick<EntryDoc, "_id" | "rev" | "userId">;

/** Waiting players whose gift is in (a live wrapped parcel). */
async function waitingGivers(
	eventId: ObjectId,
	session: Session
): Promise<Waiting[]> {
	const entries = await SecretSantaEntryModel.find(
		{ eventId, state: "waiting" },
		{ rev: 1, userId: 1 },
		{ session }
	).lean<Waiting[]>();
	if (entries.length === 0) {
		return [];
	}
	const parcels = await SecretSantaParcelModel.find(
		{
			eventId,
			live: true,
			santaId: { $in: entries.map((e) => e.userId) },
			state: "wrapped",
		},
		{ santaId: 1 },
		{ session }
	).lean<Pick<ParcelDoc, "santaId">[]>();
	const withGift = new Set(parcels.map((p) => String(p.santaId)));
	return entries.filter((e) => withGift.has(String(e.userId)));
}

/**
 * Write the given links: each entry gets its recipient and Santa, its parcel
 * gets the recipient. Every entry must still be at the revision read, so a
 * gift taken back meanwhile aborts the whole transaction.
 */
async function writeLinks(
	eventId: ObjectId,
	links: { entry: Waiting; recipient: string; santa: string }[],
	now: Date,
	session: Session
): Promise<void> {
	const result = await SecretSantaEntryModel.bulkWrite(
		links.map(({ entry, recipient, santa }) => ({
			updateOne: {
				filter: { _id: entry._id, rev: entry.rev ?? 0 },
				update: {
					$inc: { rev: 1 },
					$set: {
						matchedAt: now,
						recipientId: recipient,
						santaId: santa,
						state: "matched",
					},
				},
			},
		})),
		{ session }
	);
	if (result.modifiedCount !== links.length) {
		throw new Error("Secret Santa entries changed while matching.");
	}
	await SecretSantaParcelModel.bulkWrite(
		links.map(({ entry, recipient }) => ({
			updateOne: {
				filter: { eventId, live: true, santaId: entry.userId },
				update: { $set: { recipientId: recipient } },
			},
		})),
		{ session }
	);
}

/** Pair the waiting givers into one new cycle. Returns the number matched. */
async function matchIntoCycle(
	event: EventDoc,
	waiting: Waiting[],
	now: Date,
	session: Session
): Promise<number> {
	const byUser = new Map(waiting.map((e) => [String(e.userId), e]));
	const ids = [...byUser.keys()];
	const order = cycleApart(ids, event.year, await blocksAmong(ids));
	if (order.length === 0) {
		return 0;
	}
	const pairs = cyclePairs(order);
	const santaOf = new Map(pairs.map((p) => [p.recipient, p.santa]));
	await writeLinks(
		event._id,
		pairs.map((pair) => ({
			entry: byUser.get(pair.santa) as Waiting,
			recipient: pair.recipient,
			santa: santaOf.get(pair.santa) as string,
		})),
		now,
		session
	);
	await santaNotify(
		order.map((userId) => ({
			message: `Your gift has a recipient. Who it is stays a secret until ${utcLabel(event.opensAt)}, when gifts open.`,
			recipientId: userId,
			title: "Secret Santa: you have been matched",
			type: "santa.matched",
		})),
		session
	);
	return order.length;
}

/**
 * Rolling match while joining is open: two or more waiting givers form a new
 * cycle. Safe to run any number of times and from several places at once.
 */
export function matchWaiting(eventId: ObjectId, now: Date): Promise<number> {
	return withTransaction(async (session) => {
		const event = await SecretSantaEventModel.findOne(
			{
				_id: eventId,
				finalizedAt: null,
				signupClosesAt: { $gt: now },
				signupOpensAt: { $lte: now },
				status: "active",
			},
			null,
			{ session }
		).lean<EventDoc>();
		if (!event) {
			return 0;
		}
		const waiting = await waitingGivers(event._id, session);
		if (waiting.length < 2) {
			return 0;
		}
		return await matchIntoCycle(event, waiting, now, session);
	});
}

export interface FinalResult {
	/** Lone giver slotted into an existing cycle. */
	inserted: number;
	matched: number;
	/** Lone giver with no cycle at all: the gift went back. */
	returned: number;
}

/**
 * Slot `lone` between a random giver A and their recipient B. Not where B
 * deleted their account: that entry is gone, so the link cannot be moved. Nor
 * next to a player with a block between them (#4424).
 */
async function insertIntoCycle(
	event: EventDoc,
	lone: Waiting,
	now: Date,
	session: Session
): Promise<boolean> {
	const entries = await SecretSantaEntryModel.find(
		{ eventId: event._id, recipientId: { $ne: null }, state: "matched" },
		{ recipientId: 1, rev: 1, userId: 1 },
		{ session }
	)
		.sort({ _id: 1 })
		.lean<(Waiting & Pick<EntryDoc, "recipientId">)[]>();
	const here = new Set(entries.map(({ userId }) => String(userId)));
	const apart = await blockedEitherWay(
		lone.userId,
		entries.map(({ userId }) => userId)
	);
	const matched = entries.filter(
		(e) =>
			here.has(String(e.recipientId)) &&
			!apart.has(String(e.userId)) &&
			!apart.has(String(e.recipientId))
	);
	if (matched.length === 0) {
		return false;
	}
	const giver = matched[
		rollInt(
			generateServerSeed(),
			`secret-santa:${event.year}`,
			0,
			matched.length
		)
	] as Waiting & { recipientId: ObjectId };
	const recipient = String(giver.recipientId);
	const loneId = String(lone.userId);
	// A gives to the lone player instead of B.
	const a = await SecretSantaEntryModel.updateOne(
		{ _id: giver._id, rev: giver.rev ?? 0 },
		{ $inc: { rev: 1 }, $set: { recipientId: lone.userId } },
		{ session }
	);
	// B's Santa is now the lone player.
	const b = await SecretSantaEntryModel.updateOne(
		{ eventId: event._id, state: "matched", userId: giver.recipientId },
		{ $inc: { rev: 1 }, $set: { santaId: lone.userId } },
		{ session }
	);
	if (a.modifiedCount !== 1 || b.modifiedCount !== 1) {
		throw new Error("Secret Santa entries changed while matching.");
	}
	await SecretSantaParcelModel.updateOne(
		{ eventId: event._id, live: true, santaId: giver.userId },
		{ $set: { recipientId: lone.userId } },
		{ session }
	);
	await writeLinks(
		event._id,
		[{ entry: lone, recipient, santa: String(giver.userId) }],
		now,
		session
	);
	await santaNotify(
		[
			{
				message: `Your gift has a recipient. Who it is stays a secret until ${utcLabel(event.opensAt)}, when gifts open.`,
				recipientId: loneId,
				title: "Secret Santa: you have been matched",
				type: "santa.matched",
			},
		],
		session
	);
	return true;
}

/**
 * The last match, once joining has closed. Sets `finalizedAt` (opening
 * waits for it) and pairs whoever is still waiting. Runs every minute after
 * the close so a gift that landed at the last second is not left behind, and
 * so players kept apart by a block get their place or their gift one by one.
 */
export function finalMatch(
	eventId: ObjectId,
	now: Date
): Promise<FinalResult | null> {
	return withTransaction(async (session) => {
		const live = { signupClosesAt: { $lte: now }, status: "active" as const };
		await SecretSantaEventModel.updateOne(
			{ _id: eventId, finalizedAt: null, ...live },
			{ $set: { finalizedAt: now } },
			{ session }
		);
		const event = await SecretSantaEventModel.findOne(
			{ _id: eventId, ...live },
			null,
			{ session }
		).lean<EventDoc>();
		if (!event) {
			return null;
		}
		const result: FinalResult = { inserted: 0, matched: 0, returned: 0 };
		const waiting = await waitingGivers(event._id, session);
		if (waiting.length >= 2) {
			result.matched = await matchIntoCycle(event, waiting, now, session);
			if (result.matched > 0) {
				return result;
			}
		}
		const [lone] = waiting;
		if (!lone) {
			return result;
		}
		if (await insertIntoCycle(event, lone, now, session)) {
			result.inserted = 1;
			return result;
		}
		const parcel = await SecretSantaParcelModel.findOne(
			{ eventId: event._id, live: true, santaId: lone.userId },
			{ _id: 1 },
			{ session }
		).lean<Pick<ParcelDoc, "_id">>();
		if (parcel) {
			await returnParcel(parcel._id, "solo", now, session);
		}
		await SecretSantaEntryModel.updateOne(
			{ _id: lone._id, rev: lone.rev ?? 0 },
			{ $inc: { rev: 1 }, $set: { state: "returned" } },
			{ session }
		);
		await santaNotify(
			[
				{
					message: `Nobody was left to match you with in Secret Santa ${event.year}, so your gift is back in your inventory.`,
					recipientId: lone.userId,
					title: "Secret Santa: your gift came back",
					type: "santa.solo",
				},
			],
			session
		);
		result.returned = 1;
		return result;
	});
}
