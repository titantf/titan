import { describe, expect, test } from "bun:test";

import {
	formatUtcDateTime,
	MIN_WEEK_LEAD_MS,
	nextUtcWeekday,
	startOfUtcDay,
	WEEKDAY,
} from "./utc-week";

const iso = (from: string, weekday: number, lead?: number) =>
	nextUtcWeekday(new Date(from), weekday, lead).toISOString();

describe("nextUtcWeekday", () => {
	test("next Sunday is Sunday 00:00 UTC", () => {
		// Wednesday 21 Oct 2026 12:00 UTC.
		expect(iso("2026-10-21T12:00:00Z", WEEKDAY.sunday)).toBe(
			"2026-10-25T00:00:00.000Z"
		);
	});

	test("uses the UTC calendar day, whatever the caller's zone", () => {
		// Saturday 24 Oct 17:00 UTC is already Sunday in Singapore; in UTC it is
		// still Saturday, 7 hours before Sunday. Under the one day minimum the
		// round runs to the Sunday after.
		expect(iso("2026-10-24T17:00:00Z", WEEKDAY.sunday)).toBe(
			"2026-11-01T00:00:00.000Z"
		);
		// With no minimum it is the coming midnight.
		expect(iso("2026-10-24T17:00:00Z", WEEKDAY.sunday, 0)).toBe(
			"2026-10-25T00:00:00.000Z"
		);
	});

	test("on the weekday itself it is a week later", () => {
		// Wednesday 21 Oct 00:30 UTC.
		expect(iso("2026-10-21T00:30:00Z", WEEKDAY.wednesday)).toBe(
			"2026-10-28T00:00:00.000Z"
		);
		// Sunday 00:00:00 UTC exactly (the draw minute): the next draw is in 7 days.
		expect(iso("2026-10-25T00:00:00Z", WEEKDAY.sunday)).toBe(
			"2026-11-01T00:00:00.000Z"
		);
	});

	test("the round that followed the old Singapore schedule is 7 days and 8 hours, not 8 hours", () => {
		// The last Singapore-time lottery draws Saturday 16:00 UTC; the job opens
		// the next one a few minutes later.
		expect(iso("2026-12-05T16:03:00Z", WEEKDAY.sunday)).toBe(
			"2026-12-13T00:00:00.000Z"
		);
		// Community week: old end Tuesday 16:00 UTC.
		expect(iso("2026-12-01T16:03:00Z", WEEKDAY.wednesday)).toBe(
			"2026-12-09T00:00:00.000Z"
		);
	});

	test("always UTC midnight of that weekday, between 1 and 8 days away", () => {
		for (let h = 0; h < 24 * 21; h += 5) {
			const from = new Date(Date.UTC(2026, 0, 1) + h * 3_600_000);
			for (const weekday of [WEEKDAY.sunday, WEEKDAY.wednesday]) {
				const at = nextUtcWeekday(from, weekday);
				expect(at.getUTCDay()).toBe(weekday);
				expect(at.getTime()).toBe(startOfUtcDay(at).getTime());
				const lead = at.getTime() - from.getTime();
				expect(lead).toBeGreaterThanOrEqual(MIN_WEEK_LEAD_MS);
				expect(lead).toBeLessThanOrEqual(8 * 86_400_000);
			}
		}
	});
});

test("startOfUtcDay", () => {
	expect(
		startOfUtcDay(new Date("2026-12-01T07:59:00+08:00")).toISOString()
	).toBe("2026-11-30T00:00:00.000Z");
});

test("formatUtcDateTime prints the UTC wall clock with the label", () => {
	expect(formatUtcDateTime(new Date("2026-10-25T00:00:00Z"))).toBe(
		"Sun, 25 Oct 2026, 00:00 UTC"
	);
	// 07:30 on the 25th in Singapore is still the 24th in UTC.
	expect(formatUtcDateTime(new Date("2026-10-25T07:30:00+08:00"))).toBe(
		"Sat, 24 Oct 2026, 23:30 UTC"
	);
});
