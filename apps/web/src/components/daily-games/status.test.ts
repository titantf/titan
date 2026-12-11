/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { SAMPLE_NOW, SAMPLE_STATES, sampleState } from "./sample-daily-games";
import { blockedReason, coinStatus, gamesLeftToday, weekdayOf } from "./status";
import type { DailyGamesState } from "./types";

const stateOf = (name: (typeof SAMPLE_STATES)[number]): DailyGamesState => {
	const state = sampleState(name);
	if (!state) {
		throw new Error(`${name} is a signed-out sample`);
	}
	return state;
};

describe("coinStatus", () => {
	test("each sample state lands on the status it is named for", () => {
		expect(coinStatus(stateOf("ready"), SAMPLE_NOW)).toEqual({
			coins: 2,
			kind: "play",
		});
		expect(coinStatus(stateOf("unclaimed"), SAMPLE_NOW).kind).toBe("claim");
		expect(coinStatus(stateOf("missed"), SAMPLE_NOW).kind).toBe("claim");
		expect(coinStatus(stateOf("bonus-due"), SAMPLE_NOW).kind).toBe("claim");
		expect(coinStatus(stateOf("all-played"), SAMPLE_NOW)).toEqual({
			coins: 1,
			kind: "all-played",
		});
		expect(coinStatus(stateOf("week-complete"), SAMPLE_NOW).kind).toBe("play");
	});

	test("no coin left: the wait is the time to the reset, 7 h 12 min", () => {
		expect(coinStatus(stateOf("spent"), SAMPLE_NOW)).toEqual({
			kind: "empty",
			msLeft: (7 * 60 + 12) * 60_000,
		});
	});

	test("a full pocket asks for a play before the claim", () => {
		const state = { ...stateOf("unclaimed"), coins: 3 };
		expect(coinStatus(state, SAMPLE_NOW).kind).toBe("pocket-full");
	});
});

describe("blockedReason", () => {
	test("played today wins over no coin; a coin and a fresh game is free", () => {
		const spent = stateOf("spent");
		expect(blockedReason(spent, "supply-drop")).toBe("played-today");
		expect(blockedReason(spent, "payload-push")).toBe("no-coin");
		expect(blockedReason(stateOf("ready"), "payload-push")).toBeNull();
		expect(gamesLeftToday(stateOf("all-played"))).toEqual([]);
	});
});

describe("weekdayOf", () => {
	test("reads the day key as a UTC day", () => {
		expect(weekdayOf("2026-11-30")).toBe("Mon");
		expect(weekdayOf("2026-11-27")).toBe("Fri");
	});
});

describe("sample states", () => {
	test("every signed-in sample follows the account rules", () => {
		for (const name of SAMPLE_STATES) {
			const state = sampleState(name);
			if (!state) {
				continue;
			}
			expect(state.coins).toBeLessThanOrEqual(state.maxCoins);
			expect(state.week.stamps.length).toBeLessThanOrEqual(state.week.size);
			expect(state.games).toHaveLength(3);
		}
		expect(sampleState("signed-out")).toBeNull();
	});
});
