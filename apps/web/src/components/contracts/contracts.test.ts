/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { countdownLabel, formatCountdown } from "./contract-countdown";
import {
	allComplete,
	clampProgress,
	completedCount,
	fileNumber,
	formatCount,
	progressPercent,
	segmentsFor,
} from "./contract-math";

const FILE_NUMBER_RE = /^No\. \d{4}$/u;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe("formatCountdown", () => {
	test("hours and minutes", () => {
		expect(formatCountdown(7 * HOUR + 12 * MIN)).toBe("7h 12m");
	});
	test("rounds minutes up, so the last seconds still read 1m", () => {
		expect(formatCountdown(7 * HOUR + 11 * MIN + 30_000)).toBe("7h 12m");
		expect(formatCountdown(20_000)).toBe("1m");
	});
	test("drops a zero part", () => {
		expect(formatCountdown(3 * HOUR)).toBe("3h");
		expect(formatCountdown(2 * DAY)).toBe("2d");
	});
	test("days and hours for the weekly reset", () => {
		expect(formatCountdown(4 * DAY + 5 * HOUR + 59 * MIN)).toBe("4d 5h");
		expect(formatCountdown(DAY + 2 * HOUR + 30 * MIN)).toBe("1d 2h");
	});
	test("minutes only under an hour", () => {
		expect(formatCountdown(45 * MIN)).toBe("45m");
		expect(formatCountdown(59 * MIN + 1000)).toBe("1h");
	});
	test("null when the time is up or bad", () => {
		expect(formatCountdown(0)).toBeNull();
		expect(formatCountdown(-5000)).toBeNull();
		expect(formatCountdown(Number.NaN)).toBeNull();
	});
	test("label", () => {
		const now = Date.parse("2026-11-29T16:48:00Z");
		expect(countdownLabel("2026-11-30T00:00:00Z", now)).toBe("New in 7h 12m");
		expect(countdownLabel("2026-11-29T00:00:00Z", now)).toBe(
			"New contracts any moment"
		);
	});
});

describe("progress", () => {
	test("clamps to 0..goal", () => {
		expect(clampProgress(3120, 5000)).toBe(3120);
		expect(clampProgress(7000, 5000)).toBe(5000);
		expect(clampProgress(-4, 5000)).toBe(0);
		expect(clampProgress(2.7, 5)).toBe(2);
		expect(clampProgress(3, 0)).toBe(0);
		expect(clampProgress(Number.NaN, 5)).toBe(0);
	});
	test("percent rounds down and caps at 100", () => {
		expect(progressPercent(3120, 5000)).toBe(62);
		expect(progressPercent(4999, 5000)).toBe(99);
		expect(progressPercent(5000, 5000)).toBe(100);
		expect(progressPercent(9000, 5000)).toBe(100);
		expect(progressPercent(0, 5000)).toBe(0);
		expect(progressPercent(1, 0)).toBe(0);
	});
	test("segments: one per step for small goals, else 10", () => {
		expect(segmentsFor(3)).toBe(3);
		expect(segmentsFor(10)).toBe(10);
		expect(segmentsFor(1)).toBe(10);
		expect(segmentsFor(5000)).toBe(10);
	});
	test("counts are grouped", () => {
		expect(formatCount(5000)).toBe("5,000");
		expect(formatCount(-3)).toBe("0");
	});
});

describe("all complete", () => {
	const done = { completedAt: "2026-11-29T10:00:00Z" };
	const open = { completedAt: null };
	test("every contract done", () => {
		expect(allComplete([done, done, done])).toBe(true);
	});
	test("one open is not all", () => {
		expect(allComplete([done, open, done])).toBe(false);
	});
	test("an empty set is not complete", () => {
		expect(allComplete([])).toBe(false);
	});
	test("counts the done ones", () => {
		expect(completedCount([done, open, done, open, open])).toBe(2);
	});
});

describe("fileNumber", () => {
	test("stable four digits", () => {
		expect(fileNumber("d-1")).toBe(fileNumber("d-1"));
		expect(fileNumber("d-1")).toMatch(FILE_NUMBER_RE);
	});
});
