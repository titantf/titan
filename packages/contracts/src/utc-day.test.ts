import { describe, expect, test } from "bun:test";

import {
	DAY_MS,
	nextUtcDay,
	utcDay,
	utcWeek,
	utcWeekResetsAt,
	utcWeekStart,
} from "./utc-day";

describe("UTC days and weeks", () => {
	test("a day runs from 00:00 UTC to the next", () => {
		const late = new Date("2026-12-09T23:59:59.999Z");
		expect(utcDay(late)).toBe("2026-12-09");
		expect(nextUtcDay(late).toISOString()).toBe("2026-12-10T00:00:00.000Z");
		expect(utcDay(new Date(late.getTime() + 1))).toBe("2026-12-10");
		expect(nextUtcDay(new Date("2026-12-10T00:00:00.000Z")).getTime()).toBe(
			Date.UTC(2026, 11, 10) + DAY_MS
		);
	});

	test("a week starts on Monday 00:00 UTC", () => {
		// 9 Dec 2026 is a Wednesday.
		const wednesday = new Date("2026-12-09T10:00:00.000Z");
		expect(utcWeekStart(wednesday).toISOString()).toBe(
			"2026-12-07T00:00:00.000Z"
		);
		expect(utcWeek(wednesday)).toBe("2026-12-07");
		expect(utcWeek(new Date("2026-12-13T23:59:59.999Z"))).toBe("2026-12-07");
		expect(utcWeek(new Date("2026-12-14T00:00:00.000Z"))).toBe("2026-12-14");
		expect(utcWeekResetsAt(wednesday).toISOString()).toBe(
			"2026-12-14T00:00:00.000Z"
		);
	});
});
