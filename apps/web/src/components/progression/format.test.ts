/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { formatDateRange, formatLongDate, passDates } from "./format";

const START = "2026-01-05T00:00:00.000Z";
const END = "2026-02-05T00:00:00.000Z";

describe("formatLongDate", () => {
	test("day, short month and year in UTC", () => {
		expect(formatLongDate(START)).toBe("5 Jan 2026");
	});

	test("a campaign imported without dates sends '': no RangeError", () => {
		expect(formatLongDate("")).toBe("Unknown");
		expect(formatLongDate("not a date")).toBe("Unknown");
	});
});

describe("formatDateRange", () => {
	test("start and end", () => {
		expect(formatDateRange(START, END)).toBe("5 Jan 2026 to 5 Feb 2026");
	});

	test("a missing date is left out", () => {
		expect(formatDateRange("", "")).toBe("");
		expect(formatDateRange(START, "")).toBe("From 5 Jan 2026");
		expect(formatDateRange("", END)).toBe("Until 5 Feb 2026");
	});
});

describe("passDates", () => {
	test("the last day counts, and the list shows the days staff picked", () => {
		const { endsAt, startsAt } = passDates("2026-01-05", "2026-02-05");
		expect(startsAt).toBe("2026-01-05T00:00:00.000Z");
		expect(endsAt).toBe("2026-02-05T23:59:59.000Z");
		expect(formatDateRange(startsAt, endsAt)).toBe("5 Jan 2026 to 5 Feb 2026");
	});

	test("a pass of one day is not over when it starts", () => {
		const { endsAt, startsAt } = passDates("2026-01-05", "2026-01-05");
		expect(Date.parse(endsAt)).toBeGreaterThan(Date.parse(startsAt));
	});
});
