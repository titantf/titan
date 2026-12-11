/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	DAY_MS,
	dayOfWeek,
	dayStart,
	formatLeft,
	HOUR_MS,
	monthEnd,
	monthStart,
	nextDailyReset,
	WEEK_MS,
	weekEnd,
	weekNumber,
	weekShare,
	weekStart,
} from "./guilds-week";

// Tuesday 1 December 2026, 10:30 UTC.
const TUESDAY = Date.UTC(2026, 11, 1, 10, 30);

describe("the guild week", () => {
	test("starts Monday 00:00 UTC", () => {
		expect(new Date(weekStart(TUESDAY)).toISOString()).toBe(
			"2026-11-30T00:00:00.000Z"
		);
		expect(weekStart(weekStart(TUESDAY))).toBe(weekStart(TUESDAY));
		expect(weekStart(weekStart(TUESDAY) - 1)).toBe(
			weekStart(TUESDAY) - WEEK_MS
		);
	});

	test("ends the next Monday", () => {
		expect(new Date(weekEnd(TUESDAY)).toISOString()).toBe(
			"2026-12-07T00:00:00.000Z"
		);
	});

	test("days run Monday 0 to Sunday 6", () => {
		expect(dayOfWeek(TUESDAY)).toBe(1);
		expect(dayOfWeek(weekStart(TUESDAY))).toBe(0);
		expect(dayOfWeek(weekEnd(TUESDAY) - 1)).toBe(6);
	});

	test("ISO week numbers", () => {
		expect(weekNumber(TUESDAY)).toBe(49);
		expect(weekNumber(Date.UTC(2026, 0, 1))).toBe(1);
		expect(weekNumber(Date.UTC(2027, 0, 1))).toBe(53);
		expect(weekNumber(Date.UTC(2027, 0, 4))).toBe(1);
	});

	test("share of the week gone", () => {
		expect(weekShare(weekStart(TUESDAY))).toBe(0);
		expect(weekShare(weekStart(TUESDAY) + WEEK_MS / 2)).toBe(0.5);
	});
});

describe("formatLeft", () => {
	test("two largest units, cut down, never rounded up", () => {
		expect(formatLeft(4 * DAY_MS + 10 * HOUR_MS + 59 * 60_000)).toBe(
			"4 d 10 h"
		);
		expect(formatLeft(2 * DAY_MS)).toBe("2 d");
		expect(formatLeft(5 * HOUR_MS + 12 * 60_000 + 59_000)).toBe("5 h 12 min");
		expect(formatLeft(3 * HOUR_MS)).toBe("3 h");
		expect(formatLeft(42 * 60_000)).toBe("42 min");
		expect(formatLeft(59_000)).toBe("0 min");
		expect(formatLeft(-5)).toBe("0 min");
	});
});

describe("the daily reset and the month", () => {
	test("the day starts and resets at 00:00 UTC", () => {
		expect(new Date(dayStart(TUESDAY)).toISOString()).toBe(
			"2026-12-01T00:00:00.000Z"
		);
		expect(new Date(nextDailyReset(TUESDAY)).toISOString()).toBe(
			"2026-12-02T00:00:00.000Z"
		);
		expect(nextDailyReset(dayStart(TUESDAY))).toBe(dayStart(TUESDAY) + DAY_MS);
	});

	test("the race month is the UTC calendar month", () => {
		expect(new Date(monthStart(TUESDAY)).toISOString()).toBe(
			"2026-12-01T00:00:00.000Z"
		);
		expect(new Date(monthEnd(TUESDAY)).toISOString()).toBe(
			"2027-01-01T00:00:00.000Z"
		);
		expect(monthEnd(Date.UTC(2027, 1, 10))).toBe(Date.UTC(2027, 2, 1));
		expect(monthStart(Date.UTC(2027, 0, 1) - 1)).toBe(Date.UTC(2026, 11, 1));
	});
});
