/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type {
	DailyGamesState,
	PlayResult,
	PlayView,
} from "@hype/contracts/daily-games/types";

import { blockedReason, coinStatus, gamesLeftToday, weekdayOf } from "./status";

const NOW = Date.UTC(2026, 10, 30, 16, 48);
const PLAYED: PlayResult = {
	outcome: 1,
	rewards: [
		{ amount: 22, kind: "gems" },
		{ amount: 50, kind: "xp" },
	],
};

/** A player on 30 November 2026 who played the first `played` games. */
const stateWith = (
	played: number,
	over: Partial<DailyGamesState>
): DailyGamesState => ({
	balances: { gems: 100, xp: 1000 },
	claimedToday: true,
	coins: 0,
	daysInRow: 1,
	games: (["supply-drop", "payload-push", "locker-match"] as const).map(
		(id, index) => ({ id, playedToday: index < played ? PLAYED : null })
	),
	maxCoins: 3,
	missedDays: 0,
	nextResetAt: "2026-12-01T00:00:00.000Z",
	openPlay: null,
	week: {
		bonus: [],
		bonusCosmeticOneIn: 20,
		completed: 0,
		size: 7,
		stamps: [],
	},
	...over,
});

const READY = stateWith(0, { coins: 2 });
const UNCLAIMED = stateWith(0, { claimedToday: false, coins: 1 });
const ALL_PLAYED = stateWith(3, { coins: 1 });
const SPENT = stateWith(1, { coins: 0 });

describe("coinStatus", () => {
	test("today's coin first, then the coins and the games that are left", () => {
		expect(coinStatus(READY, NOW)).toEqual({ coins: 2, kind: "play" });
		expect(coinStatus(UNCLAIMED, NOW).kind).toBe("claim");
		expect(coinStatus({ ...UNCLAIMED, coins: 0 }, NOW).kind).toBe("claim");
		expect(coinStatus(ALL_PLAYED, NOW)).toEqual({
			coins: 1,
			kind: "all-played",
		});
	});

	test("no coin left: the wait is the time to the reset, 7 h 12 min", () => {
		expect(coinStatus(SPENT, NOW)).toEqual({
			kind: "empty",
			msLeft: (7 * 60 + 12) * 60_000,
		});
	});

	test("a full pocket asks for a play before the claim", () => {
		const state = { ...UNCLAIMED, coins: 3 };
		expect(coinStatus(state, NOW).kind).toBe("pocket-full");
	});

	test("a game that was started comes before the coins, not before a claim", () => {
		const openPlay: PlayView = {
			board: { crates: [null, null, null], picked: null },
			done: false,
			game: "supply-drop",
			id: "play",
			result: null,
			turn: 0,
		};
		const open = { game: "supply-drop", kind: "unfinished" } as const;
		const at = (over: Partial<DailyGamesState>) =>
			coinStatus(stateWith(0, { openPlay, ...over }), NOW);
		// It said "No coin left today" while a paid game waited.
		expect(at({ coins: 0 })).toEqual(open);
		expect(at({ coins: 1 })).toEqual(open);
		expect(at({ claimedToday: false, coins: 3 })).toEqual(open);
		expect(at({ claimedToday: false, coins: 0 }).kind).toBe("claim");
	});
});

describe("blockedReason", () => {
	test("played today wins over no coin; a coin and a fresh game is free", () => {
		expect(blockedReason(SPENT, "supply-drop")).toBe("played-today");
		expect(blockedReason(SPENT, "payload-push")).toBe("no-coin");
		expect(blockedReason(READY, "payload-push")).toBeNull();
		expect(gamesLeftToday(ALL_PLAYED)).toEqual([]);
	});
});

describe("weekdayOf", () => {
	test("reads the day key as a UTC day", () => {
		expect(weekdayOf("2026-11-30")).toBe("Mon");
		expect(weekdayOf("2026-11-27")).toBe("Fri");
	});
});
