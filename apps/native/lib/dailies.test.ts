/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { DailiesState } from "@hype/contracts/progression";

import {
	dailyRewardLabel,
	dailyTaskAction,
	doneOnWebsite,
	resetPassed,
	steamGroupBlock,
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

test("a claimed task whose wait is over needs a new answer", () => {
	const resetsAt = "2026-12-28T10:00:00.000Z";
	const at = Date.parse(resetsAt);
	const claimed = { available: false, resetsAt };
	const passed = (task: { available: boolean; resetsAt: string | null }) =>
		resetPassed({ tasks: [task] }, at);
	expect(resetPassed({ tasks: [claimed] }, at - 1)).toBe(false);
	expect(passed(claimed)).toBe(true);
	expect(passed({ available: true, resetsAt: null })).toBe(false);
	expect(passed({ available: false, resetsAt: null })).toBe(false);
});

test("a new week of playtime rewards needs a new answer", () => {
	const weeklyResetsAt = "2027-01-04T00:00:00.000Z";
	const at = Date.parse(weeklyResetsAt);
	expect(resetPassed({ tasks: [], weeklyResetsAt }, at - 1)).toBe(false);
	expect(resetPassed({ tasks: [], weeklyResetsAt }, at)).toBe(true);
	expect(resetPassed({ tasks: [] }, at)).toBe(false);
});

test("a reaction is given on the website, a comment in the app", () => {
	expect(doneOnWebsite({ key: "forumReact" })).toBe(true);
	expect(doneOnWebsite({ key: "forumComment" })).toBe(false);
});

describe("the Steam group reward", () => {
	test("a member can claim it, also before Steam has answered", () => {
		expect(steamGroupBlock("member")).toBeNull();
		expect(steamGroupBlock(undefined)).toBeNull();
	});

	test("anyone else reads why not; only a player outside it can join", () => {
		expect(steamGroupBlock("not-member")).toEqual({
			join: true,
			text: "You are not in the group yet.",
		});
		expect(steamGroupBlock("private")?.join).toBe(false);
		expect(steamGroupBlock("private")?.text).toContain("public");
		expect(steamGroupBlock("unavailable")?.text).toContain("Try again");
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
