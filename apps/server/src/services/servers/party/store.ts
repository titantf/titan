// Reading and changing a party (titantf/titan#2202). Every change reads the
// party in its own transaction, drops who has gone, applies one rule
// (./rules.ts) and keeps the party's places in the server queue in step.
import { randomInt } from "node:crypto";
import { PARTY_CODE_LENGTH, PARTY_CODE_LETTERS } from "@hype/contracts/party";
import { type mongoose, PartyMessageModel, PartyModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { BRIEF_STALE_MS, cached } from "../../stats/cache";
import { ownSteamIds } from "../live-state/read";
import { loadLive } from "../live-state/store";
import { loadQueueWorld } from "../queue/world";
import { changeLines, writeLines } from "./chat-lines";
import { followMoves, noteMoves, tellContracts } from "./contracts";
import { syncQueue } from "./queue-rows";
import { type PartyRow, type Playing, pruned } from "./rules";
import { keptUntil } from "./seen";

type ObjectId = mongoose.Types.ObjectId;
export type Session = mongoose.ClientSession;

const RETRIES = 20;
/** The names of the servers are read this often. */
const NAMES_TTL_MS = 5000;

export const newCode = () =>
	Array.from(
		{ length: PARTY_CODE_LENGTH },
		() => PARTY_CODE_LETTERS[randomInt(PARTY_CODE_LETTERS.length)]
	).join("");

/**
 * The servers' names as the server list shows them, by id. They hardly ever
 * change, and working them out reads the whole list, so the last ones are
 * answered while they are read again (#4614).
 */
const serverNames = (now: Date): Promise<Map<string, string>> =>
	cached(
		"servers:party:names",
		NAMES_TTL_MS,
		async () => {
			const { servers } = await loadQueueWorld(now);
			return new Map([...servers].map(([id, { name }]) => [id, name]));
		},
		BRIEF_STALE_MS
	);

/** Everybody on one of our servers right now. */
export async function loadPlaying(now: Date): Promise<Playing> {
	const [live, names] = await Promise.all([loadLive(), serverNames(now)]);
	return new Map(
		[...live].flatMap(([id, doc]) => {
			const server = { id, name: names.get(id) ?? doc.hostname };
			return ownSteamIds(doc, now).steamIds.map(
				(steamId) => [steamId, server] as const
			);
		})
	);
}

/** The party the player is in, as it was saved last. */
export const findPartyOf = (
	userId: ObjectId,
	session: Session | null = null
): Promise<PartyRow | null> =>
	PartyModel.findOne({ "members.userId": userId })
		.session(session)
		.lean<PartyRow | null>();

export const findParty = (
	id: ObjectId | string,
	session: Session | null = null
): Promise<PartyRow | null> =>
	PartyModel.findById(id).session(session).lean<PartyRow | null>();

/** Saves `after` over `before`; without `after` the party is over. */
export async function saveParty(
	before: PartyRow,
	after: PartyRow | null,
	now: Date,
	session: Session
): Promise<void> {
	if (after === before) {
		return;
	}
	if (after) {
		const { _id, ...fields } = after;
		await PartyModel.updateOne(
			{ _id },
			{ $set: { ...fields, expiresAt: keptUntil(now) } },
			{ session }
		);
		await writeLines(_id, changeLines(before, after), now, session);
	} else {
		await PartyModel.deleteOne({ _id: before._id }, { session });
		await PartyMessageModel.deleteMany({ partyId: before._id }, { session });
	}
	noteMoves(before, after, session);
	await syncQueue(before, after, now, session);
}

export async function inTransaction<T>(
	run: (session: Session) => Promise<T>
): Promise<T> {
	let moved: ReadonlySet<string> = new Set();
	const result = await withTransaction(
		(session) => {
			moved = followMoves(session);
			return run(session);
		},
		{ maxRetries: RETRIES }
	);
	await tellContracts(moved);
	return result;
}

const differs = (before: PartyRow, after: PartyRow | null) =>
	!after ||
	after.members.length !== before.members.length ||
	after.invites.length !== before.invites.length ||
	after.requests.length !== before.requests.length;

/** The party without who has gone, saved when that changed it. */
export async function settled(
	before: PartyRow,
	playing: Playing,
	now: Date,
	session: Session
): Promise<PartyRow | null> {
	const after = pruned(before, playing, now);
	if (!differs(before, after)) {
		return before;
	}
	await saveParty(before, after, now, session);
	return after;
}

/** Whether somebody has gone, or an invite or a request is over. */
export const hasGone = (party: PartyRow, playing: Playing, now: Date) =>
	differs(party, pruned(party, playing, now));

/** Drops who has gone, if anybody has. */
export async function settleParty(
	party: PartyRow,
	playing: Playing,
	now: Date
): Promise<PartyRow | null> {
	if (!hasGone(party, playing, now)) {
		return party;
	}
	return await inTransaction(async (session) => {
		const current = await findParty(party._id, session);
		return current && (await settled(current, playing, now, session));
	});
}
