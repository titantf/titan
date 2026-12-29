// The rules of a party (titantf/titan#2202) without a database.
import { describe, expect, test } from "bun:test";
import {
	PARTY_ASK_MS,
	PARTY_AWAY_MS,
	PARTY_GONE_MS,
	partySize,
	readPartyCode,
} from "@hype/contracts/party";
import { mongoose } from "@hype/db";

import {
	isListed,
	joinAnswer,
	type PartyPlayer,
	type PartyRow,
	type Playing,
	present,
	pruned,
	withInvite,
	withMember,
	withoutMember,
	withReady,
	withRemoved,
	withRequest,
} from "./rules";

const NOW = new Date("2026-12-26T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const NOBODY: Playing = new Map();

const player = (n: number): PartyPlayer => ({
	steamId: `7656119800000000${n}`,
	userId: new mongoose.Types.ObjectId(String(n).repeat(24)),
});
const [one, two, three, four] = [player(1), player(2), player(3), player(4)];

const partyOf = (
	members: readonly PartyPlayer[],
	over: Partial<PartyRow> = {}
): PartyRow => ({
	_id: new mongoose.Types.ObjectId(),
	code: "ABCDEFGH",
	createdAt: NOW,
	expiresAt: NOW,
	invites: [],
	joinMode: "open",
	leaderId: one.userId,
	leaderSteamId: one.steamId,
	members: members.map((member, n) => ({
		...member,
		joinedAt: ago(60_000 - n),
		readyAt: null,
		seenAt: NOW,
	})),
	removed: [],
	requests: [],
	target: null,
	title: "",
	...over,
});

const seen = (party: PartyRow, who: PartyPlayer, ms: number): PartyRow => ({
	...party,
	members: party.members.map((member) =>
		member.steamId === who.steamId ? { ...member, seenAt: ago(ms) } : member
	),
});

const steamIds = (party: PartyRow | null) =>
	party?.members.map((member) => member.steamId);

describe("the leader", () => {
	test("leaves: who joined first after them leads", () => {
		const next = withoutMember(partyOf([one, two, three]), one.userId);
		expect(next?.leaderSteamId).toBe(two.steamId);
		expect(steamIds(next)).toEqual([two.steamId, three.steamId]);
	});

	test("leaves or falls silent: who is away does not lead", () => {
		const party = seen(partyOf([one, two, three]), two, PARTY_AWAY_MS + 1);
		const gone = seen(party, one, PARTY_GONE_MS + 1);
		expect(pruned(gone, NOBODY, NOW)?.leaderSteamId).toBe(three.steamId);
		const isHere = ({ steamId }: PartyPlayer) => steamId === three.steamId;
		expect(withoutMember(party, one.userId, isHere)?.leaderSteamId).toBe(
			three.steamId
		);
		// Nobody is there: somebody has to lead.
		expect(withoutMember(party, one.userId, () => false)?.leaderSteamId).toBe(
			two.steamId
		);
	});

	test("somebody else leaves: the leader stays", () => {
		const next = withoutMember(partyOf([one, two]), two.userId);
		expect(next?.leaderSteamId).toBe(one.steamId);
	});

	test("the last one leaves: the party is over", () => {
		expect(withoutMember(partyOf([one]), one.userId)).toBeNull();
	});
});

test("who is out takes the invites they sent along, not those of others", () => {
	const open = partyOf([one, two], { joinMode: "invite" });
	const party = withInvite(
		withInvite(open, three, two.userId, NOW),
		four,
		one.userId,
		NOW
	);
	for (const next of [
		withoutMember(party, two.userId),
		withRemoved(party, two.userId),
	]) {
		expect(next?.invites.map((invite) => invite.steamId)).toEqual([
			four.steamId,
		]);
	}
});

describe("silence", () => {
	test("away after a minute, out after a quarter of an hour", () => {
		const away = seen(partyOf([one, two]), two, PARTY_AWAY_MS + 1);
		expect(present(away, NOBODY, NOW).here).toHaveLength(1);
		expect(steamIds(pruned(away, NOBODY, NOW))).toHaveLength(2);
		const gone = seen(partyOf([one, two]), one, PARTY_GONE_MS + 1);
		expect(pruned(gone, NOBODY, NOW)?.leaderSteamId).toBe(two.steamId);
	});

	test("on a server of ours nobody is away", () => {
		const party = seen(partyOf([one, two]), two, PARTY_GONE_MS + 1);
		const playing: Playing = new Map([
			[two.steamId, { id: "a", name: "Dustbowl" }],
		]);
		expect(steamIds(pruned(party, playing, NOW))).toHaveLength(2);
		expect(present(party, playing, NOW).here).toHaveLength(2);
	});

	test("old invites and questions end", () => {
		const party = withRequest(
			withInvite(partyOf([one]), two, one.userId, ago(PARTY_ASK_MS)),
			three,
			ago(PARTY_ASK_MS - 1000)
		);
		const next = pruned(party, NOBODY, NOW);
		expect(next?.invites).toHaveLength(0);
		expect(next?.requests).toHaveLength(1);
	});
});

describe("joining", () => {
	const ask = (party: PartyRow, byCode = false) =>
		joinAnswer(party, two.userId, byCode);

	test("open, on request and by invite only", () => {
		expect(ask(partyOf([one]))).toBe("join");
		expect(ask(partyOf([one], { joinMode: "ask" }))).toBe("ask");
		const closed = partyOf([one], { joinMode: "invite" });
		expect(ask(closed)).toBe("closed");
		expect(ask(closed, true)).toBe("join");
		expect(ask(withInvite(closed, two, one.userId, NOW))).toBe("join");
	});

	test("a full party takes nobody, a mission takes six", () => {
		const team = [1, 3, 4, 5, 6, 7].map(player);
		const mission = "mission:mvm_decoy/mvm_decoy_advanced2";
		expect(ask(partyOf(team, { target: mission }), true)).toBe("full");
		expect(ask(partyOf(team))).toBe("join");
	});

	test("removed players come back when they are invited again", () => {
		const party = withRemoved(partyOf([one, two]), two.userId) as PartyRow;
		expect(ask(party, true)).toBe("removed");
		expect(ask(withInvite(party, two, one.userId, NOW))).toBe("join");
	});

	test("joining answers every invite and question of theirs", () => {
		const party = withMember(
			withRequest(withInvite(partyOf([one]), two, one.userId, NOW), two, NOW),
			two,
			NOW
		);
		expect(party.invites).toHaveLength(0);
		expect(party.requests).toHaveLength(0);
		expect(ask(party)).toBe("member");
	});
});

describe("ready", () => {
	test("the leader always is, away players hold nobody up", () => {
		const party = seen(
			withReady(partyOf([one, two, three, four]), two.userId, NOW),
			four,
			PARTY_AWAY_MS + 1
		);
		const { here, notReady } = present(party, NOBODY, NOW);
		expect(here).toHaveLength(3);
		expect(notReady.map((member) => member.steamId)).toEqual([three.steamId]);
	});
});

test("listed: a free place, somebody there, not by invite only", () => {
	expect(isListed(partyOf([one]), NOBODY, NOW)).toBe(true);
	expect(isListed(partyOf([one], { joinMode: "invite" }), NOBODY, NOW)).toBe(
		false
	);
	const away = seen(partyOf([one]), one, PARTY_AWAY_MS + 1);
	expect(isListed(away, NOBODY, NOW)).toBe(false);
});

test("sizes and codes", () => {
	expect(partySize("mode:mvm-x1000")).toBe(6);
	expect(partySize("mode:dustbowl")).toBe(12);
	expect(partySize(null)).toBe(12);
	expect(readPartyCode(" https://titan.tf/party/abcd-efgh ")).toBe("ABCDEFGH");
	expect(readPartyCode("ABCDEFG0")).toBeNull();
});
