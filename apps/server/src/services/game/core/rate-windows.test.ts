// Window alignment of the fixed-window counters (./rate-windows.ts).
import { describe, expect, test } from "bun:test";

import { DAY_MS, MINUTE_MS, windowStart } from "./rate-windows";

describe("windowStart", () => {
	test("aligns to the UTC minute and day containing the time", () => {
		const at = new Date("2026-03-04T05:06:07.890Z");
		expect(windowStart(at, MINUTE_MS)).toEqual(
			new Date("2026-03-04T05:06:00.000Z")
		);
		expect(windowStart(at, DAY_MS)).toEqual(
			new Date("2026-03-04T00:00:00.000Z")
		);
	});

	test("a window start is its own window", () => {
		const start = new Date("2026-03-04T05:06:00.000Z");
		expect(windowStart(start, MINUTE_MS)).toEqual(start);
	});
});
