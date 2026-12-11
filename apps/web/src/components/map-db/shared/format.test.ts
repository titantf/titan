/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	creatorsLine,
	formatHours,
	formatStars,
	playersNowLabel,
	ratingLabel,
} from "./format";

const HOUR = 3600;

describe("formatHours", () => {
	test("zero and bad input read as 0", () => {
		expect(formatHours(0)).toBe("0 h");
		expect(formatHours(-5)).toBe("0 h");
		expect(formatHours(Number.NaN)).toBe("0 h");
		expect(formatHours(0, { long: true })).toBe("0 hours");
	});

	test("under an hour is never rounded down to 0", () => {
		expect(formatHours(60)).toBe("< 1 h");
		expect(formatHours(HOUR - 1, { long: true })).toBe("Under 1 hour");
	});

	test("one decimal below 10 hours", () => {
		expect(formatHours(HOUR)).toBe("1 h");
		expect(formatHours(HOUR, { long: true })).toBe("1 hour");
		expect(formatHours(2.5 * HOUR)).toBe("2.5 h");
		expect(formatHours(2.5 * HOUR, { long: true })).toBe("2.5 hours");
	});

	test("whole hours with grouping up to 10,000", () => {
		expect(formatHours(12.4 * HOUR)).toBe("12 h");
		expect(formatHours(1234 * HOUR, { long: true })).toBe("1,234 hours");
	});

	test("compact above 10,000 hours", () => {
		expect(formatHours(12_345 * HOUR)).toBe("12.3K h");
		expect(formatHours(2_500_000 * HOUR, { long: true })).toBe("2.5M hours");
	});
});

describe("ratings", () => {
	test("formatStars keeps one decimal", () => {
		expect(formatStars(4.25)).toBe("4.3");
		expect(formatStars(4)).toBe("4.0");
	});

	test("ratingLabel says when nobody rated", () => {
		expect(ratingLabel({ average: 0, count: 0 })).toBe("Not rated yet");
		expect(ratingLabel({ average: 4.31, count: 812 })).toBe(
			"Rated 4.3 of 5 by 812 players"
		);
		expect(ratingLabel({ average: 5, count: 1 })).toBe(
			"Rated 5.0 of 5 by 1 player"
		);
	});
});

describe("labels", () => {
	test("playersNowLabel", () => {
		expect(playersNowLabel(0)).toBe("No one playing now");
		expect(playersNowLabel(1)).toBe("1 player playing now");
		expect(playersNowLabel(1200)).toBe("1,200 players playing now");
	});

	test("creatorsLine", () => {
		expect(creatorsLine([])).toBeNull();
		expect(creatorsLine([" ", ""])).toBeNull();
		expect(creatorsLine(["Valve"])).toBe("by Valve");
		expect(creatorsLine(["A", "B"])).toBe("by A and B");
		expect(creatorsLine(["A", "B", "C", "D"])).toBe("by A, B and 2 more");
	});
});
