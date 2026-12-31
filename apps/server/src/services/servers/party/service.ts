// Parties (titantf/titan#2202): starting one, joining, leaving, Ready and
// what the leader decides. Every change is checked and saved here, so a page
// that is behind, a second press or another device cannot do it twice.
import { parseInterested } from "@hype/contracts/interested-limits";
import {
	type PartyJoinInput,
	type PartySettingsInput,
	type PartyState,
	readPartyCode,
} from "@hype/contracts/party";
import { mongoose, PartyModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { HttpError } from "../../../lib/http";
import { logEvent, timedPart } from "../../../lib/request-log";
import { blockedEitherWay } from "../../social/block-checks";
import { dropOldChallenge, leaveChallenge } from "../challenge-now/service";
import { tellAfter } from "../interested/fill";
import { findPlace } from "../interested/places";
import { noteMoves } from "./contracts";
import { postParty } from "./feed";
import { tellRequest } from "./notices";
import { takeOver } from "./queue-rows";
import {
	asksFor,
	isAway,
	joinAnswer,
	leads,
	ledBy,
	memberOf,
	nobodyReady,
	type PartyPlayer,
	type PartyRow,
	type Playing,
	sizeOf,
	withMember,
	withoutMember,
	withReady,
	withRemoved,
	withRequest,
} from "./rules";
import { keptUntil, notePlaying, noteSeen, seenNow } from "./seen";
import {
	findParty,
	findPartyOf,
	hasGone,
	inTransaction,
	loadPlaying,
	newCode,
	type Session,
	saveParty,
	settled,
	settleParty,
} from "./store";
import { isInvited, readPartyState } from "./view";

type ObjectId = mongoose.Types.ObjectId;

export const partyGone = () =>
	new HttpError(404, "PARTY_GONE", "This party is over.");
export const noParty = () =>
	new HttpError(409, "PARTY_NONE", "You are not in a party.");
export const partyFull = () =>
	new HttpError(409, "PARTY_FULL", "This party is full.");
/** One text for every block, so nobody learns who blocked them. */
const refused = () =>
	new HttpError(403, "PARTY_REFUSED", "You cannot join this party.");

const logParty = (
	what: string,
	party: PartyRow,
	more: Record<string, unknown> = {}
) =>
	logEvent("info", {
		action: `servers.party.${what}`,
		party: { id: String(party._id), members: party.members.length, ...more },
	});

/**
 * One change to the player's party by `change`: what it gives back is saved,
 * null ends the party. `leader`: only the leader may.
 */
export async function changeOwnParty(
	{ userId }: PartyPlayer,
	{ leader, what }: { leader: boolean; what: string },
	change: (party: PartyRow) => PartyRow | null,
	now: Date
): Promise<PartyRow | null> {
	const playing = await loadPlaying(now);
	const changed = await inTransaction(async (session) => {
		const found = await findPartyOf(userId, session);
		const party = found && (await settled(found, playing, now, session));
		if (!(party && memberOf(party, userId))) {
			throw noParty();
		}
		if (leader && !leads(party, userId)) {
			throw new HttpError(
				403,
				"PARTY_LEADER_ONLY",
				"Only the party's leader can do that."
			);
		}
		const next = change(party);
		await saveParty(party, next, now, session);
		return { next, party };
	});
	if (changed.next !== changed.party) {
		logParty(what, changed.party);
	}
	return changed.next;
}

/**
 * The open page's question: I am here, and who has gone is out. Every open
 * page asks this every few seconds, so each step that waits for the one
 * before it counts (#4614): when the API is busy, every step waits again.
 */
export async function checkParty(
	{ userId }: PartyPlayer,
	now = new Date()
): Promise<PartyState> {
	const [found, playing, invited] = await timedPart(
		"partyReads",
		Promise.all([findPartyOf(userId), loadPlaying(now), isInvited(userId)])
	);
	if (!found) {
		return await readPartyState(userId, now, { invited, party: null, playing });
	}
	const seen = seenNow(found, userId, now);
	const notes = Promise.all([
		seen === found ? null : noteSeen({ userId }, now),
		notePlaying(seen, playing, now),
	]);
	// Who has gone is dropped from the saved party, so the notes come first.
	const party = hasGone(seen, playing, now)
		? await notes.then(() => settleParty(seen, playing, now))
		: seen;
	const [state] = await timedPart(
		"partyView",
		Promise.all([
			readPartyState(userId, now, { invited, party, playing }),
			notes,
		])
	);
	return state;
}

/** The name of what they want to play; it has to be there to be played. */
async function targetFields(
	key: string | null | undefined,
	now: Date
): Promise<Pick<PartyRow, "size" | "target" | "title"> | null> {
	if (key === undefined) {
		return null;
	}
	const target = key === null ? null : parseInterested(key);
	if (!target) {
		return { size: null, target: null, title: "" };
	}
	const place = await findPlace(target, now);
	if (!place) {
		throw new HttpError(
			409,
			"PARTY_TARGET",
			"None of our servers can run this right now."
		);
	}
	return { size: place.size, target: key ?? null, title: place.title };
}

/** A new party of one. `null`: they got into one at the same moment. */
export async function createParty(
	{ steamId, userId }: PartyPlayer,
	fields: Partial<Pick<PartyRow, "joinMode" | "size" | "target" | "title">>,
	now: Date,
	session: Session
): Promise<PartyRow> {
	const party: PartyRow = {
		_id: new mongoose.Types.ObjectId(),
		code: newCode(),
		createdAt: now,
		expiresAt: keptUntil(now),
		invites: [],
		joinMode: "open",
		leaderId: userId,
		leaderSteamId: steamId,
		members: [{ joinedAt: now, readyAt: null, seenAt: now, steamId, userId }],
		removed: [],
		requests: [],
		size: null,
		target: null,
		title: "",
		...fields,
	};
	await PartyModel.create([party], { session });
	noteMoves(null, party, session);
	await takeOver(party, session);
	return party;
}

/** Starts a party; who is in one already changes that one instead. */
export async function startParty(
	player: PartyPlayer,
	{ joinMode, target }: PartySettingsInput,
	now = new Date()
): Promise<PartyState> {
	const found = await findPartyOf(player.userId);
	// Back after a break: the party they had is over, so this is a new one.
	const existing =
		found && (await settleParty(found, await loadPlaying(now), now));
	if (existing && memberOf(existing, player.userId)) {
		return leads(existing, player.userId)
			? await changeSettings(player, { joinMode, target }, now)
			: await checkParty(player, now);
	}
	const what = await targetFields(target, now);
	try {
		const party = await inTransaction((session) =>
			createParty(
				player,
				{ ...what, ...(joinMode ? { joinMode } : {}) },
				now,
				session
			)
		);
		logParty("start", party, { target: party.target });
		await Promise.all([tellAfter(party.target, now), postParty(party, now)]);
	} catch (error) {
		// A second press at the same moment: that party is the one.
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
	}
	return await readPartyState(player.userId, now);
}

/** The leader picks what they play and who may join. */
export async function changeSettings(
	player: PartyPlayer,
	{ joinMode, target }: PartySettingsInput,
	now = new Date()
): Promise<PartyState> {
	const what = await targetFields(target, now);
	let picked = false;
	const changed = await changeOwnParty(
		player,
		{ leader: true, what: "settings" },
		(party) => {
			const next = {
				...party,
				...what,
				joinMode: joinMode ?? party.joinMode,
			};
			const size = sizeOf(next);
			// Who may join can change in a party that outgrew what it plays.
			if (what && party.members.length > size) {
				throw new HttpError(
					409,
					"PARTY_TOO_BIG",
					`This is for ${size} players and your party has ${party.members.length}.`
				);
			}
			picked = next.target !== party.target;
			// Ready was for what they were going to play.
			return picked ? nobodyReady(next) : next;
		},
		now
	);
	if (picked) {
		await dropOldChallenge(player, changed?.target ?? null);
	}
	await Promise.all([
		what ? tellAfter(changed?.target, now) : null,
		postParty(changed, now),
	]);
	return await readPartyState(player.userId, now);
}

export async function setReady(
	player: PartyPlayer,
	ready: boolean,
	now = new Date()
): Promise<PartyState> {
	await changeOwnParty(
		player,
		{ leader: false, what: ready ? "ready" : "unready" },
		(party) => withReady(party, player.userId, ready ? now : null),
		now
	);
	return await readPartyState(player.userId, now);
}

/** Leaves the party; without one there is nothing to leave. */
export async function leaveParty(
	player: PartyPlayer,
	now = new Date()
): Promise<PartyState> {
	const playing = await loadPlaying(now);
	const left = await inTransaction(async (session) => {
		const party = await findPartyOf(player.userId, session);
		if (party) {
			const next = withoutMember(
				party,
				player.userId,
				(one) => !isAway(one, playing, now)
			);
			await saveParty(party, next, now, session);
		}
		return party;
	});
	if (left) {
		logParty("leave", left);
		await leaveChallenge(player);
	}
	return await readPartyState(player.userId, now);
}

/** Whoever blocked a member or is blocked by one stays apart from them. */
export async function assertWelcome(
	userId: ObjectId,
	party: PartyRow
): Promise<void> {
	const members = party.members.map((member) => member.userId);
	if ((await blockedEitherWay(userId, members)).size > 0) {
		throw refused();
	}
}

/** Moves the player into `party`, out of the one they were in. */
export async function enter(
	party: PartyRow,
	player: PartyPlayer,
	{ leave, now, playing }: { leave: boolean; now: Date; playing: Playing },
	session: Session
): Promise<PartyRow> {
	const old = await findPartyOf(player.userId, session);
	if (old && old.members.length > 1 && !leave) {
		throw new HttpError(
			409,
			"PARTY_SWITCH",
			"You are in another party. Leave it to join this one."
		);
	}
	if (old) {
		const rest = withoutMember(
			old,
			player.userId,
			(one) => !isAway(one, playing, now)
		);
		await saveParty(old, rest, now, session);
	}
	const next = withMember(party, player, now);
	await saveParty(party, next, now, session);
	return next;
}

/** The party as it is now, or an error when it is over. */
export async function currentParty(
	id: ObjectId,
	playing: Playing,
	now: Date,
	session: Session
): Promise<PartyRow> {
	const found = await findParty(id, session);
	const party = found && (await settled(found, playing, now, session));
	if (!party) {
		throw partyGone();
	}
	return party;
}

/** Joins by link, from the list or by invite; "ask" asks the leader. */
export async function joinParty(
	player: PartyPlayer,
	{ code, id, leave = false }: PartyJoinInput,
	now = new Date()
): Promise<PartyState> {
	const { userId } = player;
	const byCode = code === undefined ? null : readPartyCode(code);
	const found = byCode
		? await PartyModel.findOne({ code: byCode }).lean<PartyRow | null>()
		: await findParty(id ?? "");
	if (!found) {
		throw partyGone();
	}
	if (!memberOf(found, userId)) {
		await assertWelcome(userId, found);
	}
	const playing = await loadPlaying(now);
	const done = await inTransaction(async (session) => {
		const party = await currentParty(found._id, playing, now, session);
		const answer = joinAnswer(party, userId, byCode === party.code);
		if (answer === "removed") {
			throw refused();
		}
		if (answer === "full") {
			throw partyFull();
		}
		if (answer === "closed") {
			throw new HttpError(
				403,
				"PARTY_INVITE_ONLY",
				"Only invited players can join this party."
			);
		}
		if (answer === "ask" && !asksFor(party, userId)) {
			const next = withRequest(party, player, now);
			await saveParty(party, next, now, session);
			await tellRequest(next, player, session);
		}
		return {
			answer,
			party:
				answer === "join"
					? await enter(party, player, { leave, now, playing }, session)
					: party,
		};
	});
	if (done.answer === "join") {
		await leaveChallenge(player);
		await tellAfter(done.party.target, now);
	}
	logParty(done.answer, done.party);
	return await readPartyState(userId, now);
}

const playerIn = (party: PartyRow, steamId: string) =>
	party.members.find((member) => member.steamId === steamId);

/** Out by the leader's hand. The invite link they know opens nothing now. */
export async function removeMember(
	player: PartyPlayer,
	steamId: string,
	now = new Date()
): Promise<PartyState> {
	await changeOwnParty(
		player,
		{ leader: true, what: "remove" },
		(party) => {
			const member = playerIn(party, steamId);
			if (!member || steamId === player.steamId) {
				return party;
			}
			const next = withRemoved(party, member.userId);
			return next && { ...next, code: newCode() };
		},
		now
	);
	return await readPartyState(player.userId, now);
}

export async function handOverLead(
	player: PartyPlayer,
	steamId: string,
	now = new Date()
): Promise<PartyState> {
	await changeOwnParty(
		player,
		{ leader: true, what: "lead" },
		(party) => {
			const member = playerIn(party, steamId);
			if (!member) {
				throw new HttpError(
					409,
					"PARTY_NOT_MEMBER",
					"They are not in the party any more."
				);
			}
			return ledBy(party, member);
		},
		now
	);
	// The old leader's request was the party's.
	await leaveChallenge(player);
	return await readPartyState(player.userId, now);
}

/** A new invite link; the old one opens nothing any more. */
export async function renewCode(
	player: PartyPlayer,
	now = new Date()
): Promise<PartyState> {
	await changeOwnParty(
		player,
		{ leader: true, what: "code" },
		(party) => ({ ...party, code: newCode() }),
		now
	);
	return await readPartyState(player.userId, now);
}
