/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { CampaignSummary, MyContract } from "@hype/contracts/progression";

import {
	currentPass,
	openContracts,
	passStage,
	passStops,
	questNote,
} from "./progress";

const at = (iso: string) => Date.parse(iso);

const pass = (over: Partial<CampaignSummary> = {}): CampaignSummary => ({
	banner: "",
	ended: false,
	endsAt: "2027-02-28T15:59:00.000Z",
	id: "1",
	name: "Season 1",
	slug: "season-1",
	startsAt: "2026-12-01T00:00:00.000Z",
	...over,
});

describe("currentPass", () => {
	const season = pass();
	const event = pass({
		endsAt: "2027-01-02T16:00:00.000Z",
		id: "2",
		name: "Event",
		slug: "event",
		startsAt: "2026-12-30T16:00:00.000Z",
	});
	// The API lists the newest start first, passes that did not start included.
	const both = [event, season];

	test("a pass that did not start never takes the place of the running one", () => {
		expect(currentPass(both, at("2026-12-30T15:59:59Z"))).toBe(season);
	});

	test("with two running, the newest start wins, in any order", () => {
		const now = at("2026-12-30T16:00:00Z");
		expect(currentPass(both, now)).toBe(event);
		expect(currentPass([season, event], now)).toBe(event);
	});

	test("a pass is gone the second it ends, also from a saved answer", () => {
		expect(currentPass(both, at("2027-01-02T15:59:59Z"))).toBe(event);
		expect(currentPass(both, at("2027-01-02T16:00:00Z"))).toBe(season);
		expect(currentPass(both, at("2027-02-28T15:59:00Z"))).toBeUndefined();
	});

	test("an ended pass is never picked", () => {
		const now = at("2026-12-27T00:00:00Z");
		expect(currentPass([pass({ ended: true })], now)).toBeUndefined();
		expect(currentPass([], now)).toBeUndefined();
	});
});

describe("passStage", () => {
	test("no levels, on the way, at the last level", () => {
		expect(passStage({ level: 0 }, 0)).toBe("empty");
		expect(passStage({ level: 49 }, 50)).toBe("climbing");
		expect(passStage({ level: 50 }, 50)).toBe("done");
	});
});

describe("openContracts", () => {
	const run = (over: Partial<MyContract> = {}): MyContract => ({
		acceptedAt: "2026-12-27T12:00:00.000Z",
		completed: false,
		contract: { description: "", id: "c", name: "Street Sweeper" },
		deadline: "2026-12-28T12:00:00.000Z",
		graceEndsAt: "2026-12-30T12:00:00.000Z",
		id: "r",
		score: 0,
		scoreGoal: 0,
		status: "active",
		tasks: [],
		...over,
	});
	const lines = (item: MyContract, now: string) =>
		openContracts([item], at(now)).map(({ line }) => line);

	test("time left, then late, then gone", () => {
		expect(lines(run(), "2026-12-27T13:00:00Z")).toEqual(["23h left"]);
		expect(lines(run(), "2026-12-28T11:59:30Z")).toEqual(["30s left"]);
		expect(lines(run(), "2026-12-28T12:00:00Z")).toEqual(["Late, fee in 2d"]);
		expect(lines(run(), "2026-12-30T12:00:00Z")).toEqual([]);
	});

	test("a side contract has no late time: it is gone at the deadline", () => {
		const side = run({ graceEndsAt: null });
		expect(lines(side, "2026-12-28T11:00:00Z")).toEqual(["1h left"]);
		expect(lines(side, "2026-12-28T12:00:00Z")).toEqual([]);
	});

	test("a finished one waits for its claim, also after the deadline", () => {
		const done = run({ completed: true, status: "complete" });
		const [row] = openContracts([done], at("2027-01-10T00:00:00Z"));
		expect(row).toMatchObject({ line: "Ready to claim", ready: true });
	});

	test("an answer without a status is shown as before, without a time", () => {
		const old: MyContract = {
			acceptedAt: null,
			completed: false,
			contract: null,
			id: "old",
			tasks: [],
		};
		const claimed = { ...old, completed: true };
		expect(lines(old, "2026-12-27T13:00:00Z")).toEqual([null]);
		expect(lines(claimed, "2026-12-27T13:00:00Z")).toEqual([]);
	});
});

test("a quest says who fills it together, and that it is for Titan+", () => {
	expect(questNote({})).toBeNull();
	expect(questNote({ scope: "party" })).toBe("Your party fills it together");
	expect(questNote({ plusOnly: true, scope: "server" })).toBe(
		"The whole server fills it together · Titan+ only"
	);
});

describe("passStops", () => {
	const passAt = (level: number, xp = 320) =>
		passStops({ level, xp, xpPerLevel: 500 }, 4);
	const states = (level: number) =>
		passAt(level).stops.map(({ state }) => state);

	test("the first level is under way before any is reached", () => {
		expect(states(0)).toEqual(["current", "next", "next", "next"]);
		expect(passAt(0).lead).toBe(0.64);
		expect(passAt(0).stops[0]?.reached).toBe(false);
	});

	test("the level reached is the current one, its line as full as the XP", () => {
		expect(states(2)).toEqual(["done", "current", "next", "next"]);
		expect(passAt(2).lead).toBe(1);
		expect(passAt(2).stops.map(({ share }) => share)).toEqual([1, 0.64, 0, 0]);
		expect(passAt(2).stops[1]?.reached).toBe(true);
	});

	test("at the last level all are done", () => {
		expect(states(4)).toEqual(["done", "done", "done", "done"]);
	});
});
