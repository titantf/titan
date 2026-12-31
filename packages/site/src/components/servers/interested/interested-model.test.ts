/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
	INTERESTED_MS,
	INTERESTED_NEEDED,
	INTERESTED_NOTICE,
	type InterestedPerson,
	type InterestedState,
	MVM_TEAM,
} from "@hype/contracts/interested";

import {
	emptyPlaces,
	helpLine,
	hiddenHint,
	isFresh,
	kindChips,
	kindLine,
	linkedPlaylist,
	needLine,
	nobodyYet,
	noticeTarget,
	readKind,
	unnamedLine,
	wantAct,
	withInterest,
	withRow,
	withWant,
} from "./interested-model";

const NOW = Date.parse("2026-12-25T12:00:00.000Z");
const at = (ms: number) => new Date(NOW + ms).toISOString();
const ME = "76561198000000099";
const people = (count: number): InterestedPerson[] =>
	Array.from({ length: count }, (_, n) => ({
		avatar: "",
		flair: null,
		name: `P${n}`,
		steamId: `7656119800000000${n}`,
	}));
const PARTY = { id: "p1" } as InterestedState["party"];
const MISSION: InterestedState = nobodyYet(
	{
		map: "mvm_decoy",
		needed: MVM_TEAM,
		note: "Decoy",
		target: "mission:mvm_decoy/mvm_decoy_advanced",
		title: "Disk Deletion",
	},
	"mission"
);
const PAYLOAD: InterestedState = nobodyYet(
	{
		map: "",
		needed: INTERESTED_NEEDED,
		note: "",
		target: "mode:payload",
		title: "Payload",
	},
	"mode"
);

describe("the one button", () => {
	const act = (more: Partial<InterestedState>) =>
		wantAct({ ...MISSION, ...more });

	test("asks who wants it too until there are enough", () => {
		expect(act({})).toBe("want");
		expect(act({ count: 2 })).toBe("too");
		expect(act({ count: 2, on: "pick" })).toBe("in");
		expect(act({ count: MVM_TEAM })).toBe("join");
		expect(act({ count: MVM_TEAM, on: "pick" })).toBe("join");
	});

	test("offers a party with room before everything else", () => {
		expect(act({ count: 2, party: PARTY })).toBe("party");
		expect(act({ count: 2, on: "pick", party: PARTY })).toBe("party");
		expect(act({ count: MVM_TEAM, party: PARTY })).toBe("party");
		// Who waits for the game goes to the game.
		expect(act({ count: MVM_TEAM, on: "pick", party: PARTY })).toBe("join");
	});

	test("knows who takes part in another way", () => {
		expect(act({ count: 3, on: "queue", party: PARTY })).toBe("in");
		expect(act({ count: MVM_TEAM, on: "party" })).toBe("in");
		expect(act({ count: 3, on: "playing" })).toBe("here");
	});
});

describe("the lines", () => {
	test("say how many are missing until there are enough", () => {
		expect(needLine({ count: 0, needed: 5 })).toBe("5 players needed");
		expect(needLine({ count: 4, needed: 6 })).toBe("2 more needed");
		expect(needLine({ count: 6, needed: 6 })).toBe("Enough players");
		const playing = { needed: 6, on: "playing" } as const;
		expect(needLine({ ...playing, count: 0 })).toBe("Nobody else is waiting");
		expect(needLine({ ...playing, count: 1 })).toBe("1 player waiting to play");
		expect(emptyPlaces({ count: 0, needed: 6 })).toEqual([0, 1, 2]);
		expect(emptyPlaces({ count: 5, needed: 6 })).toEqual([0]);
		expect(emptyPlaces({ count: 9, needed: 6 })).toEqual([]);
	});

	test("explain what happens at the number, and when it ends", () => {
		const some = { count: 1, mine: false, needed: MVM_TEAM, until: null };
		expect(helpLine(some, NOW)).toContain(`At ${MVM_TEAM} players`);
		expect(helpLine(some, NOW)).toContain("Join button");
		const mine = { ...some, mine: true, until: at(42.2 * 60_000) };
		expect(helpLine(mine, NOW)).toContain("ends in 43 minutes");
		expect(helpLine({ ...mine, until: at(1) }, NOW)).toContain("in 1 minute,");
		expect(helpLine({ ...mine, count: MVM_TEAM }, NOW)).not.toContain(
			"You get a notice"
		);
	});

	test("count who is not named", () => {
		expect(unnamedLine({ count: 2, hidden: 0, people: people(2) })).toBeNull();
		expect(unnamedLine({ count: 3, hidden: 1, people: people(2) })).toBe(
			"And 1 private profile."
		);
		expect(unnamedLine({ count: 7, hidden: 2, people: people(2) })).toBe(
			"And 3 more and 2 private profiles."
		);
		expect(hiddenHint(0)).toBeUndefined();
		expect(hiddenHint(2)).toBe("2 with a private profile");
	});

	test("say what kind of thing it is", () => {
		expect(kindLine(MISSION)).toBe("Mission on Decoy");
		expect(kindLine({ ...MISSION, note: "" })).toBe("Mission on Decoy");
		expect(kindLine({ ...MISSION, title: "Expert (Decoy)" })).toBe("Mission");
		expect(kindLine(PAYLOAD)).toBe("Playlist");
		expect(kindLine({ kind: "record", map: "", note: "32:10 to beat" })).toBe(
			"Record, 32:10 to beat"
		);
		expect(kindLine({ kind: "contract", map: "", note: "" })).toBe("Contract");
		expect(kindLine({ kind: "contract", map: "", note: "Side Hustle" })).toBe(
			"Side Hustle"
		);
	});
});

describe("the list", () => {
	const mission = { ...MISSION, count: 2, people: people(2) };
	const list = { items: [mission, { ...PAYLOAD, count: 1, hidden: 1 }] };

	test("filters by the kinds somebody wants, and the one that is on", () => {
		expect(kindChips(list, null)).toEqual([
			{ count: 1, kind: "mode" },
			{ count: 1, kind: "mission" },
		]);
		expect(kindChips(list, "record").at(-1)).toEqual({
			count: 0,
			kind: "record",
		});
		expect(readKind("contract")).toBe("contract");
		expect(readKind("server")).toBeNull();
		expect(readKind(null)).toBeNull();
	});

	test("counts the player in or out once", () => {
		const press = { on: true, steamId: ME };
		const inNow = withInterest(mission, press);
		expect(inNow).toMatchObject({ count: 3, mine: true, on: "pick" });
		expect(withInterest(inNow, press)).toBe(inNow);
		expect(withInterest(inNow, { on: false, steamId: ME })).toEqual(mission);
	});

	test("takes the own face away, or the place of a private profile", () => {
		const [first] = people(1);
		const mine = { ...mission, hidden: 0, mine: true, on: "pick" as const };
		const named = withInterest(mine, {
			on: false,
			steamId: first?.steamId ?? "",
		});
		expect(named).toMatchObject({ count: 1, hidden: 0, on: null });
		expect(named.people).toHaveLength(1);
		const secret = { ...mine, count: 3, hidden: 1 };
		expect(withInterest(secret, { on: false, steamId: ME })).toMatchObject({
			count: 2,
			hidden: 0,
		});
	});

	test("who waits in the queue too stays counted", () => {
		const queued = { ...mission, mine: true, on: "queue" as const };
		expect(withInterest(queued, { on: false, steamId: ME })).toMatchObject({
			count: 2,
			mine: false,
			on: "queue",
		});
	});

	test("a pick comes on top, and goes when nobody is left", () => {
		const { items } = withWant(
			{ items: [mission] },
			{ on: true, state: PAYLOAD, steamId: ME }
		);
		expect(items.map(({ target }) => target)).toEqual([
			PAYLOAD.target,
			MISSION.target,
		]);
		const out = withRow({ items }, PAYLOAD);
		expect(out.items).toEqual([mission]);
		// A row with a party that looks for players stays.
		expect(withRow({ items }, { ...PAYLOAD, party: PARTY }).items).toHaveLength(
			2
		);
	});

	test("the server's answer takes the place of the row", () => {
		const answer = { ...mission, count: 5 };
		expect(withRow(list, answer).items[0]).toBe(answer);
		expect(withRow(list, { ...answer, available: false }).items).toHaveLength(
			1
		);
		expect(withRow(list, { ...answer, kind: "server", target: "x" })).toBe(
			list
		);
	});
});

describe("the notice", () => {
	const notice = (href: string | null, type: string = INTERESTED_NOTICE) =>
		noticeTarget({ href, type });

	test("knows what to join from its link", () => {
		expect(notice("/servers?join=mode%3Amvm-x1000")).toEqual({
			kind: "mode",
			playlist: "mvm-x1000",
		});
		expect(notice("/servers?join=record%3Amvm_decoy%2Fmvm_decoy")).toEqual({
			kind: "record",
			map: "mvm_decoy",
			mission: "mvm_decoy",
		});
		expect(notice("/servers?join=javascript%3A1")).toBeNull();
		expect(notice("/servers")).toBeNull();
		expect(notice(null)).toBeNull();
		expect(notice("/servers?join=mode%3Amvm", "lfg.invite")).toBeNull();
	});

	test("has a Join button for as long as the interest lasts", () => {
		expect(isFresh({ createdAt: at(1 - INTERESTED_MS) }, NOW)).toBe(true);
		expect(isFresh({ createdAt: at(-INTERESTED_MS) }, NOW)).toBe(false);
	});

	test("opens the Play page on its playlist", () => {
		const linked = (query: string) =>
			linkedPlaylist(new URLSearchParams(query));
		expect(linked("join=mode:mvm-x1000")).toBe("mvm-x1000");
		expect(linked("playlist=payload")).toBe("payload");
		expect(linked("join=map:pl_upward")).toBeNull();
		expect(linked("")).toBeNull();
	});
});
