import { describe, expect, test } from "bun:test";

import { LIVE_TRADE_BEAT_MS } from "@hype/contracts/live-trades";

import { BUSY_MS, isInOtherTab, presenceOf } from "./presence";

describe("what the other player reads about the viewer", () => {
	test("a page in the background is away, whatever came before", () => {
		expect(presenceOf(true, { at: 0, doing: "typing" }, 1)).toBe("away");
	});

	test("busy for a moment after the last key, then just here", () => {
		const busy = { at: 1000, doing: "typing" } as const;
		expect(presenceOf(false, busy, 1000 + BUSY_MS - 1)).toBe("typing");
		expect(presenceOf(false, busy, 1000 + BUSY_MS)).toBe("here");
		expect(presenceOf(false, null, 1000)).toBe("here");
	});

	test("a hidden tab is silent while another one has the table in view", () => {
		expect(isInOtherTab(true, 1000, 1000 + LIVE_TRADE_BEAT_MS)).toBe(true);
		// That tab was closed: this one reports again.
		expect(isInOtherTab(true, 1000, 1000 + 3 * LIVE_TRADE_BEAT_MS)).toBe(false);
		expect(isInOtherTab(true, null, 1000)).toBe(false);
		expect(isInOtherTab(false, 1000, 1000)).toBe(false);
	});
});
