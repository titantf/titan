/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { DailiesState } from "@hype/contracts/progression";

import {
	dailyRewardLabel,
	dailyTaskAction,
	weeklyClaimPath,
	weeklyTierView,
	withWeeklyClaimed,
} from "./dailies";

describe("dailyTaskAction", () => {
	test("only manual tasks get a claim button", () => {
		expect(dailyTaskAction({ available: true, manual: true })).toBe("claim");
		// Automatic: a claim would 409 NOT_COMPLETED until the task is done.
		expect(dailyTaskAction({ available: true, manual: false })).toBe("go");
	});

	test("claimed tasks are done either way", () => {
		expect(dailyTaskAction({ available: false, manual: true })).toBe("done");
		expect(dailyTaskAction({ available: false, manual: false })).toBe("done");
	});
});

describe("dailyRewardLabel", () => {
	test("the post task pays the streak reward, not gems (gems: null)", () => {
		expect(dailyRewardLabel(null)).toBe("streak reward");
		expect(dailyRewardLabel(1)).toBe("1 gem");
		expect(dailyRewardLabel(25)).toBe("25 gems");
	});
});

describe("weekly playtime", () => {
	const tier = { claimable: false, claimed: false, hours: 10 };

	test("a reached tier that was not granted gets a claim button", () => {
		expect(weeklyTierView({ ...tier, claimable: true }, 12.5)).toEqual({
			claim: true,
			label: "10 hours played this week: ready to claim",
			text: "10 / 10 h",
		});
	});

	test("no button before the hours are there, nor after the claim", () => {
		expect(weeklyTierView(tier, 4.5)).toEqual({
			claim: false,
			label: "10 hours played this week: not reached yet",
			text: "4.5 / 10 h",
		});
		expect(weeklyTierView({ ...tier, claimed: true }, 12.5)).toMatchObject({
			claim: false,
			text: "Claimed",
		});
	});

	test("a claim marks only its own tier", () => {
		const row = { ...tier, claimable: true, items: [], reward: "" };
		const state: DailiesState = {
			gems: 0,
			streak: { day: 1, maxDay: 7, pearls: [] },
			tasks: [],
			weekly: [
				{ ...row, key: "a" },
				{ ...row, key: "b" },
			],
			weeklyHours: 12,
		};
		const { weekly } = withWeeklyClaimed(state, "a");
		expect(weekly.map((w) => [w.key, w.claimed, w.claimable])).toEqual([
			["a", true, false],
			["b", false, true],
		]);
	});

	test("the claim address", () => {
		expect(weeklyClaimPath("weekly10")).toBe(
			"/api/progression/dailies/weekly/weekly10/claim"
		);
	});
});
