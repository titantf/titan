// The rules of new best times and passed players (#1980), and the words for them.
import { describe, expect, test } from "bun:test";
import {
	MVM_RECORD_REWARDS,
	mvmRecordShare,
	mvmRewardLines,
	placeText,
} from "@hype/game-contract";

import { clockText, nameInLine, teamText } from "./mvm-record-told";
import { recordOf, standingOf } from "./mvm-standing";

const DAY = 86_400_000;
const runOf = (time: number, ...team: string[]) => ({
	at: new Date(DAY),
	team,
	time,
});
/** The same time, `days` later. */
const later = (run: ReturnType<typeof runOf>, days = 1) => ({
	...run,
	at: new Date(run.at.getTime() + days * DAY),
});

describe("a name in the line of a new record", () => {
	test("has no colour code and nothing that ends the line", () => {
		expect(nameInLine("<#ef8141>Poot Man")).toBe("Poot Man");
		expect(nameInLine("Ann // twitch")).toBe("Ann / twitch");
		expect(nameInLine('Evil"; quit /;/')).toBe("Evil quit /");
		expect(nameInLine(undefined)).toBe("");
	});
});

describe("a new best time", () => {
	test("is a WR only when it beats a time of other players", () => {
		expect(recordOf(100, { others: 101 })).toBe("wr");
		expect(recordOf(100, { others: 101, own: 120 })).toBe("wr");
		expect(recordOf(100, {})).toBe("first");
		expect(recordOf(100, { others: 90 })).toBe("first");
		// A tie is none.
		expect(recordOf(100, { others: 100, own: 100 })).toBeNull();
	});

	test("of the record's own holder is a PR", () => {
		expect(recordOf(90, { others: 120, own: 100 })).toBe("pr");
		expect(recordOf(90, { others: 100, own: 100 })).toBe("pr");
	});

	test("of a player who had the record's time later is a WR", () => {
		const tie = { behind: true, others: 100, own: 100 };
		expect(recordOf(99.9, tie)).toBe("wr");
		expect(recordOf(100, tie)).toBeNull();
	});

	test("is a PR when it is at least 1% faster", () => {
		expect(recordOf(99, { others: 50, own: 100 })).toBe("pr");
		expect(recordOf(99.1, { others: 50, own: 100 })).toBeNull();
		expect(recordOf(101, { others: 50, own: 100 })).toBeNull();
	});
});

describe("the place of a run", () => {
	const board = [
		runOf(100, "a", "b"),
		runOf(110, "a", "b"),
		runOf(120, "c", "d"),
		runOf(150, "me"),
	];

	test("counts each team once, and a tie is behind", () => {
		expect(standingOf(board, runOf(115, "me")).place).toBe(2);
		expect(standingOf(board, runOf(120, "me")).place).toBe(3);
		expect(standingOf([], runOf(120, "me")).place).toBe(1);
	});

	test("passes the players who were ahead, not the ones behind already", () => {
		const passed = (time: number) =>
			standingOf([...board, runOf(200, "e")], runOf(time, "me")).players.get(
				"me"
			)?.passed;
		expect(passed(115)).toEqual(["c", "d"]);
		expect(passed(90)).toEqual(["a", "b", "c", "d"]);
		expect(passed(120)).toEqual([]);
		expect(passed(160)).toEqual([]);
	});

	test("of two equal times the earlier run is ahead", () => {
		const mine = (runs: Parameters<typeof standingOf>[0]) =>
			standingOf(runs, runOf(99.5, "me")).players.get("me");
		// They had the time first: the record was theirs.
		expect(mine([later(runOf(100, "me")), runOf(100, "a")])).toEqual({
			passed: ["a"],
			record: "wr",
			seconds: 0.5,
		});
		// It was mine already, and 0.5% is no PR.
		expect(mine([runOf(100, "me"), later(runOf(100, "a"))])).toEqual({
			passed: [],
			record: null,
		});
	});

	test("never passes a teammate", () => {
		const { players } = standingOf(board, runOf(90, "me", "c"));
		expect(players.get("me")?.passed).toEqual(["a", "b", "d"]);
	});

	test("says how much faster than the time it beat", () => {
		const { players } = standingOf(board, runOf(90, "me"));
		expect(players.get("me")).toMatchObject({ record: "wr", seconds: 10 });
		const first = standingOf([], runOf(90, "me")).players.get("me");
		expect(first).toEqual({ passed: [], record: "first" });
	});
});

describe("the XP of a reward", () => {
	test("has a limit for passed players and for waves", () => {
		expect(mvmRecordShare({ kind: "passed", passed: 3 })).toBeCloseTo(0.15);
		expect(mvmRecordShare({ kind: "passed", passed: 40 })).toBe(
			MVM_RECORD_REWARDS.passed.most
		);
		expect(
			mvmRecordShare({ kind: "waves", wavePrs: 2, waveWrs: 1 })
		).toBeCloseTo(0.07);
		expect(mvmRecordShare({ kind: "waves", waveWrs: 181 })).toBe(
			MVM_RECORD_REWARDS.waves.most
		);
		expect(mvmRecordShare({ kind: "star", star: 5 })).toBe(0);
	});
});

describe("the words", () => {
	test("say what a player did and what it gave", () => {
		expect(
			mvmRewardLines([
				{ chest: "Epic", kind: "wr", seconds: 0.25, xp: 2000 },
				{ kind: "pr", xp: 500 },
				{ kind: "passed", passed: 1, place: 1, xp: 100 },
				{ kind: "waves", wavePrs: 1, waveWrs: 2, xp: 220 },
				{ chest: "Common", kind: "star", star: 2 },
				{ chest: "Uncommon", kind: "star", star: 3 },
				{ chest: "Rare", kind: "star", star: 4 },
				{ chest: "Legendary", kind: "map" },
			])
		).toEqual([
			"New WR, 0.25 s faster: +2,000 XP and an Epic Chest",
			"New PR, first time here: +500 XP",
			"Passed 1 player, now 1st: +100 XP",
			"2 wave WRs, 1 wave PR: +220 XP",
			"First 2, 3 and 4 stars on this mission: Common, Uncommon and Rare Chest",
			"5 stars on every mission of this map: a Legendary Chest",
		]);
		expect(mvmRewardLines([{ chest: "Epic", kind: "star", star: 5 }])).toEqual([
			"First 5 stars on this mission: an Epic Chest",
		]);
	});

	test("places, times and teams", () => {
		expect([1, 2, 3, 4, 11, 12, 13, 21, 112].map(placeText)).toEqual([
			"1st",
			"2nd",
			"3rd",
			"4th",
			"11th",
			"12th",
			"13th",
			"21st",
			"112th",
		]);
		expect(clockText(59)).toBe("0:59");
		expect(clockText(754.067)).toBe("12:34.067");
		expect(clockText(3723.5)).toBe("1:02:03.500");
		expect(teamText([], 1)).toBe("A player");
		expect(teamText([], 6)).toBe("A team of 6");
		expect(teamText(["Ann"], 1)).toBe("Ann");
		expect(teamText(["Ann", "Ben"], 2)).toBe("Ann and Ben");
		expect(teamText(["Ann", "Ben", "Cat", "Dan"], 6)).toBe(
			"Ann, Ben, Cat and 3 more"
		);
	});
});
