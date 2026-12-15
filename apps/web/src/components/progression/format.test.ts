/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { formatDateRange, formatLongDate } from "./format";

const START = "2026-01-05T00:00:00.000Z";
const END = "2026-02-05T00:00:00.000Z";

describe("formatLongDate", () => {
	test("legacy F d, Y in UTC", () => {
		expect(formatLongDate(START)).toBe("January 05, 2026");
	});

	test("a campaign imported without dates sends '': no RangeError", () => {
		expect(formatLongDate("")).toBe("Unknown");
		expect(formatLongDate("not a date")).toBe("Unknown");
	});
});

describe("formatDateRange", () => {
	test("start and end", () => {
		expect(formatDateRange(START, END)).toBe(
			"January 05, 2026 to February 05, 2026"
		);
	});

	test("a missing date is left out", () => {
		expect(formatDateRange("", "")).toBe("");
		expect(formatDateRange(START, "")).toBe("From January 05, 2026");
		expect(formatDateRange("", END)).toBe("Until February 05, 2026");
	});
});
