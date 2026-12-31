// The server queue's places of a party (titantf/titan#2202): the leader queues
// and every member has a row for the same servers, so the queue's matching
// (../queue/rules.ts) sends them together. Who joins gets a place, who leaves
// gives it back.
import { ChallengeNowModel, type mongoose, ServerQueueModel } from "@hype/db";

import type { PartyPlayer, PartyRow } from "./rules";

type ObjectId = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** No server yet. */
export const WAITING = {
	matchId: null,
	reservedUntil: null,
	serverId: null,
} as const;

interface Place {
	joinedAt: Date;
	matchId?: string | null;
	reservedUntil?: Date | null;
	seenAt: Date;
	serverId?: ObjectId | null;
	serverIds: ObjectId[];
	/** An `interestedKey`, when they wait for something with a name. */
	target: string | null;
	title: string;
}

/** Gives every player the same place, over the one they had. */
export async function writePlaces(
	players: readonly PartyPlayer[],
	party: { id: ObjectId; leader: string } | null,
	place: Place,
	session: Session
): Promise<void> {
	await ServerQueueModel.bulkWrite(
		players.map(({ steamId, userId }) => ({
			updateOne: {
				filter: { userId },
				update: {
					$set: {
						...WAITING,
						...place,
						partyId: party?.id ?? null,
						partyLeader: party?.leader ?? null,
						steamId,
					},
				},
				upsert: true,
			},
		})),
		{ session }
	);
}

/**
 * The leader queues for something else: who does not come along stops waiting
 * for the old one. A server that is kept for them already stays.
 */
export async function dropOldPlaces(
	partyId: ObjectId,
	coming: readonly PartyPlayer[],
	session: Session
): Promise<void> {
	await ServerQueueModel.deleteMany(
		{
			matchId: null,
			partyId,
			userId: { $nin: coming.map(({ userId }) => userId) },
		},
		{ session }
	);
}

/** A new party of one: what its player waits for already is the party's now. */
export async function takeOver(
	{ _id, leaderId, leaderSteamId }: PartyRow,
	session: Session
): Promise<void> {
	await ServerQueueModel.updateOne(
		{ userId: leaderId },
		{ $set: { partyId: _id, partyLeader: leaderSteamId } },
		{ session }
	);
	// Without it, a server they asked for would leave out who joins now.
	await ChallengeNowModel.updateOne(
		{ userId: leaderId },
		{ $set: { partyId: _id } },
		{ session }
	);
}

/** After a change of the party: its places follow its members. */
export async function syncQueue(
	before: PartyRow,
	after: PartyRow | null,
	now: Date,
	session: Session
): Promise<void> {
	const stay = new Set(after?.members.map(({ userId }) => String(userId)));
	const had = new Set(before.members.map(({ userId }) => String(userId)));
	const left = before.members
		.map(({ userId }) => userId)
		.filter((id) => !stay.has(String(id)));
	if (left.length > 0) {
		const theirs = { partyId: before._id, userId: { $in: left } };
		await ServerQueueModel.deleteMany(
			{ ...theirs, matchId: null },
			{ session }
		);
		// A server is kept for them: they may still go there.
		await ServerQueueModel.updateMany(
			theirs,
			{ $set: { partyId: null, partyLeader: null } },
			{ session }
		);
	}
	if (!after) {
		return;
	}
	if (after.target !== before.target) {
		// They play something else now: nobody waits for the old one any more.
		await ServerQueueModel.deleteMany(
			{
				matchId: null,
				partyId: after._id,
				target: { $ne: after.target ?? null },
			},
			{ session }
		);
	}
	const { leaderId, leaderSteamId, members } = after;
	const ids = members.map(({ userId }) => userId);
	const joined = members.filter(({ userId }) => !had.has(String(userId)));
	if (joined.length === 0 && leaderSteamId === before.leaderSteamId) {
		return;
	}
	// What they queued for alone ends when they join.
	await ServerQueueModel.deleteMany(
		{ userId: { $in: joined.map(({ userId }) => userId) } },
		{ session }
	);
	const rows = await ServerQueueModel.find({ userId: { $in: ids } }, null, {
		session,
	}).lean();
	const place =
		rows.find(({ userId }) => String(userId) === String(leaderId)) ?? rows[0];
	if (!place) {
		return;
	}
	const party = { id: after._id, leader: leaderSteamId };
	await ServerQueueModel.updateMany(
		{ userId: { $in: ids } },
		{ $set: { partyId: party.id, partyLeader: party.leader } },
		{ session }
	);
	if (joined.length > 0) {
		await writePlaces(
			joined,
			party,
			{
				joinedAt: place.joinedAt,
				seenAt: now,
				serverIds: place.serverIds,
				target: place.target ?? null,
				title: place.title,
			},
			session
		);
	}
}
