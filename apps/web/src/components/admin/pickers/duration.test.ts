/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	dateInputValue,
	describeDuration,
	durationEnd,
	durationSeconds,
	MAX_DURATION_SECONDS,
} from "./duration";

const NOW = new Date(2026, 11, 19, 12, 0, 0);
const day = (d: Date) => dateInputValue(d);

describe("durations", () => {
	test("presets are fixed lengths; never is 0", () => {
		expect(durationSeconds("1d", NOW)).toBe(86_400);
		expect(durationSeconds("1w", NOW)).toBe(604_800);
		expect(durationSeconds("1m", NOW)).toBe(2_592_000);
		expect(durationSeconds("never", NOW)).toBe(0);
	});

	test("a date lasts to the end of that day", () => {
		expect(durationEnd("date:2026-12-26")).toEqual(
			new Date(2026, 11, 26, 23, 59, 59)
		);
		// Noon to 23:59:59 the same day.
		expect(durationSeconds("date:2026-12-19", NOW)).toBe(12 * 3600 - 1);
		expect(durationSeconds("date:2026-12-20", NOW)).toBe(36 * 3600 - 1);
	});

	test("past, impossible and far-off dates are not valid", () => {
		expect(durationSeconds("date:2026-12-18", NOW)).toBeUndefined();
		expect(durationSeconds("date:2027-02-31", NOW)).toBeUndefined();
		expect(durationSeconds("date:2040-01-01", NOW)).toBeUndefined();
		expect(durationSeconds("date:soon" as "date:x", NOW)).toBeUndefined();
		// The date box while staff are still typing.
		expect(durationSeconds("date:", NOW)).toBeUndefined();
		const last = new Date(
			NOW.getTime() + (MAX_DURATION_SECONDS - 86_400) * 1000
		);
		expect(durationSeconds(`date:${day(last)}`, NOW)).toBeGreaterThan(0);
	});

	test("the confirm step says when it ends", () => {
		const fmt = (d: Date) => d.toISOString().slice(0, 10);
		expect(describeDuration("never", NOW, fmt)).toBe("Never ends");
		expect(describeDuration("date:2026-12-18", NOW, fmt)).toBe(
			"Pick a date in the future"
		);
		expect(describeDuration("1w", NOW, fmt)).toBe(
			`Ends ${fmt(new Date(NOW.getTime() + 604_800_000))}`
		);
	});

	test("date box values are local YYYY-MM-DD", () => {
		expect(dateInputValue(new Date(2027, 0, 5))).toBe("2027-01-05");
	});
});
