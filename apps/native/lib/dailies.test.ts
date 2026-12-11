/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { dailyRewardLabel, dailyTaskAction } from "./dailies";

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
