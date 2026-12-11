import { describe, expect, test } from "bun:test";
import {
	PULL_MAX,
	PULL_THRESHOLD,
	pullDistance,
	pullIntent,
	pullReady,
} from "./pull-refresh";

describe("pull to refresh", () => {
	test("the spinner follows at half the pace, up to a limit", () => {
		expect(pullDistance(-20)).toBe(0);
		expect(pullDistance(0)).toBe(0);
		expect(pullDistance(40)).toBe(20);
		expect(pullDistance(1000)).toBe(PULL_MAX);
	});

	test("tells a pull down from a scroll up or a sideways swipe", () => {
		expect(pullIntent(2, 3)).toBe("wait");
		expect(pullIntent(2, 20)).toBe("pull");
		expect(pullIntent(0, -20)).toBe("other");
		expect(pullIntent(30, 10)).toBe("other");
	});

	test("refreshes only past the threshold", () => {
		expect(pullReady(pullDistance(PULL_THRESHOLD * 2 - 2))).toBe(false);
		expect(pullReady(pullDistance(PULL_THRESHOLD * 2))).toBe(true);
	});
});
