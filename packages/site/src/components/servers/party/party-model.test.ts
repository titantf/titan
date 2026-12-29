/// <reference types="bun" />

// Your party on the website (titantf/titan#2202): who is ready, what the
// panel and the bar say, and what the leader starts.
import { describe, expect, test } from "bun:test";
import type { PickTarget } from "@hype/contracts/interested";
import type { Party, PartyMember } from "@hype/contracts/party";

import {
	barLine,
	footLines,
	mayStop,
	memberLine,
	myselfIn,
	nextLeader,
	openTiles,
	partyNews,
	partyTitle,
	placesLeft,
	playLine,
	readiness,
	searchTargets,
	squadOf,
	stageLine,
	startWith,
	targetLine,
	type Waits,
} from "./party-model";

const NOW = Date.parse("2026-12-26T12:00:00.000Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const IDLE: Waits = { challenge: undefined, queue: undefined };
const MISSION = "mission:mvm_decoy/mvm_decoy_advanced";

const member = (name: string, more: Partial<PartyMember> = {}): PartyMember =>
	({
		avatar: null,
		awaySince: null,
		flair: null,
		leader: false,
		name,
		playingOn: null,
		ready: false,
		steamId: `id-${name}`,
		...more,
	}) as PartyMember;

const LEAD = member("Ann", { leader: true, ready: true });

const party = (more: Partial<Party> = {}): Party => ({
	challenge: null,
	chat: { last: null, unread: 0 },
	code: "ABCD2345",
	id: "p1",
	invited: [],
	joinMode: "open",
	leading: true,
	map: "",
	members: [LEAD, member("Bo"), member("Cy", { ready: true })],
	play: null,
	requests: [],
	size: 12,
	target: null,
	title: "",
	...more,
});

describe("who is ready", () => {
	test("counts who is there and names who is late", () => {
		expect(readiness(party())).toEqual({
			all: false,
			away: 0,
			here: 3,
			ready: 2,
			waitingFor: ["Bo"],
		});
	});

	test("players who are away hold nobody up", () => {
		const state = readiness(
			party({ members: [LEAD, member("Bo", { awaySince: ago(3) })] })
		);
		expect(state).toMatchObject({ all: true, away: 1, here: 1 });
	});

	test("the leader who starts is there, whatever their pages say", () => {
		const state = readiness(
			party({ members: [{ ...LEAD, awaySince: ago(1) }] })
		);
		expect(state).toMatchObject({ all: true, away: 0, here: 1 });
	});
});

describe("members and places", () => {
	test("the longest standing member leads next", () => {
		expect(nextLeader(party())).toBe("Bo");
		expect(nextLeader(party({ members: [LEAD] }))).toBe("");
	});

	test("who is away leads next only when nobody else is there", () => {
		const away = member("Bo", { awaySince: ago(3) });
		expect(nextLeader(party({ members: [LEAD, away, member("Cy")] }))).toBe(
			"Cy"
		);
		expect(nextLeader(party({ members: [LEAD, away] }))).toBe("Bo");
	});

	test("open places are drawn up to six tiles, one while there is room", () => {
		expect(openTiles(party())).toEqual([0, 1, 2]);
		const seven = Array.from({ length: 7 }, (_, at) => member(`m${at}`));
		expect(openTiles(party({ members: seven }))).toEqual([0]);
		const full = party({ members: seven.slice(0, 6), size: 6 });
		expect(openTiles(full)).toEqual([]);
		expect(placesLeft(full)).toBe(0);
	});

	test("the line under a name", () => {
		expect(memberLine(LEAD, NOW)).toEqual({
			look: "ready",
			text: "Leader, ready",
		});
		expect(memberLine(member("Bo"), NOW).text).toBe("Not ready");
		expect(memberLine(member("Bo", { awaySince: ago(4) }), NOW)).toEqual({
			look: "away",
			text: "Away 4 min",
		});
		expect(memberLine(member("Bo", { awaySince: ago(0) }), NOW).text).toBe(
			"Away 1 min"
		);
	});

	test("the word on the stage", () => {
		expect(stageLine(LEAD)).toBe("Leader");
		expect(stageLine(member("Bo", { ready: true }))).toBe("Ready");
		expect(stageLine(member("Bo", { awaySince: ago(2) }))).toBe("Away");
	});

	test("the places around you leave you out", () => {
		const places = squadOf(party(), "id-Ann", () => null);
		expect(places.map((place) => place?.name ?? null)).toEqual([
			"Bo",
			"Cy",
			null,
			null,
		]);
	});

	test("you are found by your SteamID", () => {
		expect(myselfIn(party(), "id-Cy")?.name).toBe("Cy");
		expect(myselfIn(party(), null)).toBeNull();
	});
});

describe("what it plays", () => {
	test("the heading and its kind", () => {
		expect(partyTitle(party())).toBe("Your party");
		expect(partyTitle(party({ title: "Payload" }))).toBe("Payload");
		expect(targetLine(party())).toBe("Nothing picked yet");
		expect(targetLine(party({ map: "mvm_decoy", target: MISSION }))).toBe(
			"Mission on Decoy"
		);
	});

	test("the line under it says the kind, and the map of a mission", () => {
		const line = (target: string, map = "") => targetLine({ map, target });
		expect(line("mode:payload", "pl_upward")).toBe("Playlist");
		expect(line("map:pl_upward", "pl_upward")).toBe("Map");
		expect(line(`contract:${"a".repeat(24)}`)).toBe("Contract");
		expect(line(MISSION.replace("mission:", "record:"), "mvm_decoy")).toBe(
			"Record"
		);
	});

	test("a mission gets a server of its own, unless none can run it", () => {
		const challenge = {
			kind: "mission",
			map: "mvm_decoy",
			mission: "mvm_decoy_advanced",
		} as const;
		expect(startWith(party())).toBe("pick");
		expect(startWith(party({ challenge, target: MISSION }))).toBe("challenge");
		expect(startWith(party({ target: MISSION }))).toBe("queue");
	});

	test("a playlist is always queued for", () => {
		const challenge: Party["challenge"] = {
			gamemodes: { any: [], none: [] },
			kind: "rule",
			maps: { any: [{ match: "exact", pattern: "pl_upward" }], none: [] },
		};
		expect(startWith(party({ challenge, target: "mode:payload" }))).toBe(
			"queue"
		);
		expect(startWith(party({ challenge, target: "map:pl_upward" }))).toBe(
			"challenge"
		);
	});

	test("the picker finds words of the name and of the map", () => {
		const items = [
			{
				key: "a",
				kind: "mission",
				map: "mvm_decoy",
				note: "Decoy",
				title: "Disk Deletion",
			},
			{ key: "b", kind: "mode", map: "pl_upward", note: "", title: "Payload" },
		] as unknown as PickTarget[];
		const found = (text: string, kind: PickTarget["kind"] | null = null) =>
			searchTargets(items, { kind, text }).map(({ title }) => title);
		expect(found("")).toHaveLength(2);
		expect(found("DECOY disk")).toEqual(["Disk Deletion"]);
		expect(found("upward")).toEqual(["Payload"]);
		expect(found("", "mode")).toEqual(["Payload"]);
		expect(found("decoy payload")).toEqual([]);
	});
});

describe("the lines", () => {
	test("where the way to a server stands", () => {
		expect(playLine(null, IDLE, NOW)).toBeNull();
		const waiting = {
			...IDLE,
			queue: { joinedAt: ago(1), match: null, state: "waiting" },
		} as Waits;
		expect(playLine(null, waiting, NOW)?.text).toStartWith(
			"In the queue, 1:00"
		);
		const matched = {
			...IDLE,
			queue: { joinedAt: null, match: null, state: "matched" },
		} as Waits;
		expect(playLine(null, matched, NOW)).toEqual({
			ready: true,
			text: "Your server is ready",
		});
		expect(
			playLine({ kind: "challenge", title: "Decoy" }, IDLE, NOW)?.text
		).toBe("Getting a server");
	});

	test("a member stops their wait only when the leader does not wait", () => {
		const waits = (state: "idle" | "waiting", mayLeave = false): Waits => ({
			...IDLE,
			queue: { joinedAt: null, match: null, mayLeave, state },
		});
		const follower = party({ leading: false });
		expect(mayStop(party(), IDLE)).toBe(true);
		expect(mayStop(follower, IDLE)).toBe(false);
		expect(mayStop(follower, waits("waiting", false))).toBe(false);
		expect(mayStop(follower, waits("waiting", true))).toBe(true);
		expect(mayStop(follower, waits("idle"))).toBe(false);
	});

	test("the bar says the first thing that matters", () => {
		const bar = (more: Partial<Party>, steamId = "id-Ann") =>
			barLine(party(more), IDLE, { now: NOW, steamId });
		expect(bar({})).toBe("2 of 3 ready");
		expect(bar({}, "id-Bo")).toBe("You are not ready");
		expect(bar({ members: [LEAD] })).toBe("Only you so far");
		expect(
			bar({ requests: [{ name: "Dee" }] as unknown as Party["requests"] })
		).toBe("Dee asks to join");
		expect(bar({ play: { kind: "queue", title: "Payload" } })).toBe(
			"In the queue"
		);
	});

	test("the leader reads who is late, a member who starts", () => {
		expect(footLines(party())).toEqual({
			line: "Waiting for Bo",
			title: "2 of 3 ready",
		});
		expect(footLines(party({ leading: false })).line).toBe(
			"Ann picks what you play"
		);
		expect(footLines(party({ leading: false, target: MISSION })).line).toBe(
			"Ann starts when everyone is ready"
		);
	});

	test("the leader reads who stays behind", () => {
		const members = [
			LEAD,
			member("Bo", { ready: true }),
			member("Cy", { awaySince: ago(2) }),
		];
		expect(footLines(party({ members, target: MISSION }))).toEqual({
			line: "1 player away stays behind",
			title: "Everyone is ready",
		});
	});
});

describe("news", () => {
	test("tells who leads now and who is out", () => {
		const before = party({ leading: false });
		expect(partyNews(before, party())).toBe("You lead the party now.");
		expect(partyNews(before, null)).toBe("You are not in the party any more.");
		expect(partyNews(party({ members: [LEAD] }), null)).toBeNull();
		expect(partyNews(before, before)).toBeNull();
	});
});
