// The rules of a party (titantf/titan#2202) without a database: who is in it,
// who leads, who is away or ready, and what joining it takes. Every function
// gives the changed party back and leaves the one it got alone.
import {
	type OpenParty,
	PARTY_ASK_MS,
	PARTY_AWAY_MS,
	PARTY_GONE_MS,
	PARTY_WAITING_MAX,
	partySize,
} from "@hype/contracts/party";
import type { mongoose } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

export interface PartyPlayer {
	steamId: string;
	userId: ObjectId;
}

export interface Member extends PartyPlayer {
	/** Up to where they read the party's chat. */
	chatReadAt?: Date | null;
	joinedAt: Date;
	readyAt?: Date | null;
	seenAt: Date;
}

/** A party as it is saved (packages/db/src/models/party.ts). */
export interface PartyRow {
	_id: ObjectId;
	code: string;
	createdAt: Date;
	expiresAt: Date;
	invites: (PartyPlayer & { byId: ObjectId; sentAt: Date })[];
	joinMode: OpenParty["joinMode"];
	leaderId: ObjectId;
	leaderSteamId: string;
	members: Member[];
	removed: ObjectId[];
	requests: (PartyPlayer & { sentAt: Date })[];
	size?: number | null;
	target?: string | null;
	title: string;
}

/** SteamID64 of everybody on one of our servers, with the server. */
export type Playing = ReadonlyMap<string, { id: string; name: string }>;

const REMOVED_MAX = 50;

const same = (a: ObjectId, b: ObjectId) => String(a) === String(b);
const isOf =
	(userId: ObjectId) =>
	(one: { userId: ObjectId }): boolean =>
		same(one.userId, userId);
const without = <T extends { userId: ObjectId }>(
	list: readonly T[],
	userId: ObjectId
): T[] => list.filter((one) => !same(one.userId, userId));

const silentMs = (member: Member, now: Date) =>
	now.getTime() - member.seenAt.getTime();

/** No open page and on no server of ours. */
export const isAway = (member: Member, playing: Playing, now: Date) =>
	silentMs(member, now) > PARTY_AWAY_MS && !playing.has(member.steamId);

const isGone = (member: Member, playing: Playing, now: Date) =>
	silentMs(member, now) > PARTY_GONE_MS && !playing.has(member.steamId);

const waits = ({ sentAt }: { sentAt: Date }, now: Date) =>
	now.getTime() - sentAt.getTime() < PARTY_ASK_MS;

export const memberOf = (party: PartyRow, userId: ObjectId) =>
	party.members.find(isOf(userId));
export const leads = (party: PartyRow, userId: ObjectId) =>
	same(party.leaderId, userId);
export const invitedTo = (party: PartyRow, userId: ObjectId) =>
	party.invites.find(isOf(userId));
export const asksFor = (party: PartyRow, userId: ObjectId) =>
	party.requests.find(isOf(userId));

export const sizeOf = (party: Pick<PartyRow, "size" | "target">) =>
	party.size ?? partySize(party.target ?? null);
export const isFull = (party: PartyRow) =>
	party.members.length >= sizeOf(party);

/** Makes a member the leader. The leader needs no Ready. */
export const ledBy = (party: PartyRow, { steamId, userId }: PartyPlayer) => ({
	...party,
	leaderId: userId,
	leaderSteamId: steamId,
});

/**
 * The party without a member and the invites they sent; null when nobody is
 * left. After its leader the longest standing member leads who `isHere`: one
 * who is away can start nothing.
 */
export function withoutMember(
	party: PartyRow,
	userId: ObjectId,
	isHere: (member: Member) => boolean = () => true
): PartyRow | null {
	const members = without(party.members, userId);
	const [longest] = members;
	if (!longest) {
		return null;
	}
	const next = {
		...party,
		invites: party.invites.filter((one) => !same(one.byId, userId)),
		members,
	};
	return leads(party, userId)
		? ledBy(next, members.find(isHere) ?? longest)
		: next;
}

/** Who has been silent too long is out, old invites and questions too. */
export function pruned(
	party: PartyRow,
	playing: Playing,
	now: Date
): PartyRow | null {
	let next: PartyRow | null = {
		...party,
		invites: party.invites.filter((one) => waits(one, now)),
		requests: party.requests.filter((one) => waits(one, now)),
	};
	for (const member of party.members) {
		if (next && isGone(member, playing, now)) {
			next = withoutMember(
				next,
				member.userId,
				(one) => !isAway(one, playing, now)
			);
		}
	}
	return next;
}

/** Joined: the answer to every invite and question of theirs. */
export function withMember(
	party: PartyRow,
	{ steamId, userId }: PartyPlayer,
	now: Date
): PartyRow {
	return {
		...party,
		invites: without(party.invites, userId),
		members: [
			...without(party.members, userId),
			{ joinedAt: now, readyAt: null, seenAt: now, steamId, userId },
		],
		removed: party.removed.filter((id) => !same(id, userId)),
		requests: without(party.requests, userId),
	};
}

/** Out by the leader's hand: they come back only when invited again. */
export function withRemoved(
	party: PartyRow,
	userId: ObjectId
): PartyRow | null {
	const next = withoutMember(party, userId);
	return (
		next && {
			...next,
			removed: [
				...next.removed.filter((id) => !same(id, userId)),
				userId,
			].slice(-REMOVED_MAX),
		}
	);
}

export const withInvite = (
	party: PartyRow,
	{ steamId, userId }: PartyPlayer,
	byId: ObjectId,
	now: Date
): PartyRow => ({
	...party,
	invites: [
		...without(party.invites, userId),
		{ byId, sentAt: now, steamId, userId },
	].slice(-PARTY_WAITING_MAX),
	removed: party.removed.filter((id) => !same(id, userId)),
});

export const withoutInvite = (party: PartyRow, userId: ObjectId): PartyRow => ({
	...party,
	invites: without(party.invites, userId),
});

export const withRequest = (
	party: PartyRow,
	{ steamId, userId }: PartyPlayer,
	now: Date
): PartyRow => ({
	...party,
	requests: [
		...without(party.requests, userId),
		{ sentAt: now, steamId, userId },
	].slice(-PARTY_WAITING_MAX),
});

export const withoutRequest = (
	party: PartyRow,
	userId: ObjectId
): PartyRow => ({
	...party,
	requests: without(party.requests, userId),
});

export const withReady = (
	party: PartyRow,
	userId: ObjectId,
	readyAt: Date | null
): PartyRow => ({
	...party,
	members: party.members.map((member) =>
		same(member.userId, userId)
			? { ...member, readyAt: readyAt && (member.readyAt ?? readyAt) }
			: member
	),
});

export const nobodyReady = (party: PartyRow): PartyRow => ({
	...party,
	members: party.members.map((member) => ({ ...member, readyAt: null })),
});

/** What somebody who wants in gets. `byCode`: they have the invite link. */
export function joinAnswer(
	party: PartyRow,
	userId: ObjectId,
	byCode: boolean
): "ask" | "closed" | "full" | "join" | "member" | "removed" {
	if (memberOf(party, userId)) {
		return "member";
	}
	if (party.removed.some((id) => same(id, userId))) {
		return "removed";
	}
	if (isFull(party)) {
		return "full";
	}
	if (byCode || invitedTo(party, userId) || party.joinMode === "open") {
		return "join";
	}
	return party.joinMode === "ask" ? "ask" : "closed";
}

export const isReady = (party: PartyRow, member: Member) =>
	leads(party, member.userId) || Boolean(member.readyAt);

/** Who goes when the leader starts, and who of them is not ready yet. */
export function present(party: PartyRow, playing: Playing, now: Date) {
	const here = party.members.filter(
		(member) => leads(party, member.userId) || !isAway(member, playing, now)
	);
	return { here, notReady: here.filter((member) => !isReady(party, member)) };
}

/** A list everybody sees: a place is free and somebody is there. */
export const isListed = (party: PartyRow, playing: Playing, now: Date) =>
	party.joinMode !== "invite" &&
	!isFull(party) &&
	party.members.some((member) => !isAway(member, playing, now));
