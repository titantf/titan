/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import type { DailiesState, DailyTask } from "./types";
import { claimedWords, resetPassed, waitingRewards } from "./use-claim-all";

const task = (key: DailyTask["key"], patch: Partial<DailyTask> = {}) =>
	({ available: true, key, manual: true, ...patch }) as DailyTask;

const tier = (key: string, claimable: boolean, claimed = false) =>
	({ claimable, claimed, key }) as DailiesState["weekly"][number];

describe("waitingRewards", () => {
	test("only what a press collects now, the weekly rewards last", () => {
		const state = {
			tasks: [
				task("steamGroup"),
				task("post", { manual: false }),
				task("visit", { available: false }),
			],
			weekly: [tier("a", true), tier("b", true, true), tier("c", false)],
		};
		expect(waitingRewards(state, null)).toEqual([
			{ key: "steamGroup", kind: "task" },
			{ key: "a", kind: "week" },
		]);
	});

	test("a task that cannot be collected yet is left out", () => {
		const state = { tasks: [task("steamGroup")], weekly: [] };
		expect(waitingRewards(state, "steamGroup")).toEqual([]);
	});
});

describe("resetPassed (#4472)", () => {
	const resetsAt = "2026-12-28T00:00:00.000Z";
	const at = Date.parse(resetsAt);

	test("a collected task is asked for again once its wait is over", () => {
		const tasks = [task("steamGroup", { available: false, resetsAt })];
		expect(resetPassed({ tasks }, at - 1)).toBe(false);
		expect(resetPassed({ tasks }, at)).toBe(true);
	});

	test("the weekly rewards are asked for again after Monday 00:00 UTC", () => {
		expect(resetPassed({ tasks: [], weeklyResetsAt: resetsAt }, at - 1)).toBe(
			false
		);
		expect(resetPassed({ tasks: [], weeklyResetsAt: resetsAt }, at)).toBe(true);
	});

	test("an open task and an answer without the weekly reset ask nothing", () => {
		const tasks = [
			task("visit", { resetsAt: null }),
			task("post", { available: false, resetsAt: null }),
		];
		expect(resetPassed({ tasks }, at)).toBe(false);
	});
});

describe("claimedWords", () => {
	test("gems and items in one line", () => {
		expect(claimedWords(1, [])).toBe("You collected 1 gem.");
		expect(claimedWords(30, ["1x Mann Co. Key"])).toBe(
			"You collected 30 gems, 1x Mann Co. Key."
		);
		expect(claimedWords(0, [])).toBe("");
	});
});
