// Gift submissions close (`giftDeadlineAt`): players who were matched and
// wrapped nothing are removed and banned, and the cycle is re-linked over the
// players who gave, so every wrapped parcel goes to a player who gave too.
import { SANTA_BAN_YEARS } from "@hype/contracts/secret-santa";
import {
	SecretSantaBanModel,
	SecretSantaEntryModel,
	SecretSantaEventModel,
	SecretSantaParcelModel,
	SecretSantaThreadModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { loadProfileCards } from "../core/user-cards";
import type {
	EntryDoc,
	EventDoc,
	ObjectId,
	ParcelDoc,
	SantaNotice,
	Session,
} from "./common";
import { sameId, santaNotify, utcLabel } from "./common";
import type { Pair } from "./matching";
import { relinkCycle } from "./matching";
import { returnParcel } from "./parcels";

/** A Secret Santa ban ends this many years after the missed deadline. */
export function banExpiry(deadline: Date): Date {
	const until = new Date(deadline);
	until.setUTCFullYear(until.getUTCFullYear() + SANTA_BAN_YEARS);
	return until;
}

export type DeadlineResult =
	| { status: "skipped" }
	| {
			givers: number;
			grinches: number;
			rematched: number;
			solo: boolean;
			status: "relinked";
	  };

async function markGrinches(
	event: EventDoc,
	grinches: EntryDoc[],
	session: Session
): Promise<SantaNotice[]> {
	if (grinches.length === 0) {
		return [];
	}
	const until = banExpiry(event.giftDeadlineAt);
	await SecretSantaEntryModel.updateMany(
		{ _id: { $in: grinches.map((e) => e._id) } },
		{ $set: { state: "grinch" }, $unset: { recipientId: 1, santaId: 1 } },
		{ session }
	);
	await SecretSantaBanModel.insertMany(
		grinches.map((e) => ({
			eventId: event._id,
			expiresAt: until,
			steamId: e.steamId,
			userId: e.userId,
			year: event.year,
		})),
		{ session }
	);
	return grinches.map((e) => ({
		message: `You were matched in Secret Santa ${event.year} and did not wrap a gift, so you will not receive one. You cannot take part in Secret Santa until ${utcLabel(until)}.`,
		recipientId: e.userId,
		title: "Secret Santa: no gift given",
		type: "santa.grinch",
	}));
}

/** A grinch's chats end: read-only for the two members. */
async function closeChatsOf(
	eventId: ObjectId,
	userIds: ObjectId[],
	now: Date,
	session: Session
): Promise<void> {
	if (userIds.length === 0) {
		return;
	}
	await SecretSantaThreadModel.updateMany(
		{
			$or: [{ recipientId: { $in: userIds } }, { santaId: { $in: userIds } }],
			closedAt: null,
			eventId,
		},
		{ $set: { closedAt: now } },
		{ session }
	);
}

/** One giver left: nobody to give to, so the parcel goes back. */
async function returnSolo(
	eventId: ObjectId,
	solo: string,
	parcelId: ObjectId | undefined,
	now: Date,
	session: Session
): Promise<SantaNotice> {
	if (parcelId) {
		await returnParcel(parcelId, "solo", now, session);
	}
	await SecretSantaEntryModel.updateOne(
		{ eventId, userId: solo },
		{ $set: { state: "solo" }, $unset: { recipientId: 1, santaId: 1 } },
		{ session }
	);
	return {
		message:
			"You were the only player who wrapped a gift, so there is nobody to give it to. Your items are back in your inventory.",
		recipientId: solo,
		title: "Secret Santa: your gift came back",
		type: "santa.solo",
	};
}

/**
 * Write the re-linked pairs. For a pair that changed (`moved`), the wrapped
 * parcel follows its giver to the new recipient and the pair gets its own
 * chat; both players are told.
 */
async function writePairs(
	event: EventDoc,
	pairs: Pair[],
	moved: Pair[],
	now: Date,
	session: Session
): Promise<SantaNotice[]> {
	if (pairs.length === 0) {
		return [];
	}
	const eventId = event._id;
	const santaOf = new Map(pairs.map((p) => [p.recipient, p.santa]));
	const changed = new Set(moved);
	await SecretSantaEntryModel.bulkWrite(
		pairs.map((pair) => ({
			updateOne: {
				filter: { eventId, userId: pair.santa },
				update: {
					$set: {
						recipientId: pair.recipient,
						santaId: santaOf.get(pair.santa),
						...(changed.has(pair) ? { rematchedAt: now } : {}),
					},
				},
			},
		})),
		{ session }
	);
	if (moved.length === 0) {
		return [];
	}
	await SecretSantaParcelModel.bulkWrite(
		moved.map((pair) => ({
			updateOne: {
				filter: { eventId, santaId: pair.santa, state: "wrapped" },
				update: { $set: { recipientId: pair.recipient } },
			},
		})),
		{ session }
	);
	await SecretSantaThreadModel.bulkWrite(
		moved.map((pair) => ({
			updateOne: {
				filter: { eventId, recipientId: pair.recipient, santaId: pair.santa },
				update: { $unset: { closedAt: 1 } },
				upsert: true,
			},
		})),
		{ session }
	);
	const names = await loadProfileCards(
		moved.map((p) => p.recipient),
		{ session }
	);
	const nameOf = (id: string) => names.get(id)?.name || "another player";
	return moved.flatMap((pair) => [
		{
			message: `Your recipient did not take part. Your gift now goes to ${nameOf(pair.recipient)}. You can change it until ${utcLabel(event.finalAt)}; if you leave it, it goes as it is.`,
			recipientId: pair.santa,
			title: "Secret Santa: you have a new recipient",
			type: "santa.rematched",
		},
		{
			message:
				"Your Secret Santa did not take part, so another player is now your Secret Santa. Your gift is still on its way.",
			recipientId: pair.recipient,
			title: "Secret Santa: you have a new Santa",
			type: "santa.new_santa",
		},
	]);
}

/**
 * The deadline job. Claims the event first (`relinkedAt`) and bumps every
 * matched entry, so a wrap that is still in flight conflicts and is retried
 * against the new state; a second run changes nothing.
 */
export function runDeadline(
	eventId: ObjectId,
	now: Date
): Promise<DeadlineResult> {
	return withTransaction(async (session) => {
		const event = await SecretSantaEventModel.findOneAndUpdate(
			{
				_id: eventId,
				giftDeadlineAt: { $lte: now },
				matchedAt: { $ne: null },
				relinkedAt: null,
				status: "active",
			},
			{ $set: { relinkedAt: now } },
			{ returnDocument: "after", session }
		).lean<EventDoc>();
		if (!event) {
			return { status: "skipped" as const };
		}
		await SecretSantaEntryModel.updateMany(
			{ eventId, state: "matched" },
			{ $inc: { rev: 1 } },
			{ session }
		);
		const entries = await SecretSantaEntryModel.find(
			{ eventId, state: "matched" },
			null,
			{ session }
		)
			.sort({ order: 1 })
			.lean<EntryDoc[]>();
		const parcels = await SecretSantaParcelModel.find(
			{ eventId, state: "wrapped" },
			{ recipientId: 1, santaId: 1 },
			{ session }
		).lean<Pick<ParcelDoc, "_id" | "recipientId" | "santaId">[]>();
		const parcelOf = new Map(parcels.map((p) => [String(p.santaId), p]));
		const gave = new Set(parcelOf.keys());
		const grinches = entries.filter((e) => !gave.has(String(e.userId)));
		const notices = await markGrinches(event, grinches, session);
		await closeChatsOf(
			eventId,
			grinches.map((e) => e.userId),
			now,
			session
		);
		const { pairs, solo } = relinkCycle(
			entries.map((e) => String(e.userId)),
			gave
		);
		if (solo) {
			notices.push(
				await returnSolo(eventId, solo, parcelOf.get(solo)?._id, now, session)
			);
		}
		const entryOf = new Map(entries.map((e) => [String(e.userId), e]));
		const moved = pairs.filter(
			(p) => !sameId(entryOf.get(p.santa)?.recipientId, p.recipient)
		);
		notices.push(...(await writePairs(event, pairs, moved, now, session)));
		await santaNotify(notices, session);
		return {
			givers: gave.size,
			grinches: grinches.length,
			rematched: moved.length,
			solo: solo !== null,
			status: "relinked" as const,
		};
	});
}
