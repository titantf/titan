/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	nextSeasonalChange,
	seasonalCountdown,
	seasonalDates,
} from "./seasonal-dates";

const event = (startsAt: string, endsAt: string) => ({ endsAt, startsAt });

describe("seasonalDates", () => {
	test("the last day is the day before the end", () => {
		expect(
			seasonalDates(
				event("2027-02-06T00:00:00.000Z", "2027-02-21T00:00:00.000Z")
			)
		).toBe("6 to 20 February 2027");
	});

	test("months and years are said once where they are the same", () => {
		expect(
			seasonalDates(
				event("2027-10-01T00:00:00.000Z", "2027-11-08T00:00:00.000Z")
			)
		).toBe("1 October to 7 November 2027");
		expect(
			seasonalDates(
				event("2026-12-01T00:00:00.000Z", "2027-02-28T15:59:00.000Z")
			)
		).toBe("1 December 2026 to 28 February 2027");
	});

	test("an event of one day is one date", () => {
		expect(
			seasonalDates(
				event("2026-12-20T11:45:00.000Z", "2026-12-20T13:00:00.000Z")
			)
		).toBe("20 December 2026");
	});
});

describe("seasonalCountdown", () => {
	const lunar = event("2027-02-06T00:00:00.000Z", "2027-02-21T00:00:00.000Z");
	const at = (iso: string) => Date.parse(iso);

	test("counts to the first day of an upcoming event", () => {
		const upcoming = { ...lunar, status: "upcoming" as const };
		expect(seasonalCountdown(upcoming, at("2027-01-27T23:00:00.000Z"))).toBe(
			"Starts in 10 days"
		);
		expect(seasonalCountdown(upcoming, at("2027-02-05T01:00:00.000Z"))).toBe(
			"Starts tomorrow"
		);
	});

	test("counts to the last day of a running event", () => {
		const current = { ...lunar, status: "current" as const };
		expect(seasonalCountdown(current, at("2027-02-06T12:00:00.000Z"))).toBe(
			"Ends in 14 days"
		);
		expect(seasonalCountdown(current, at("2027-02-20T12:00:00.000Z"))).toBe(
			"Ends today"
		);
	});

	test("a past event has ended", () => {
		expect(
			seasonalCountdown(
				{ ...lunar, status: "past" },
				at("2027-03-01T00:00:00.000Z")
			)
		).toBe("Ended");
	});
});

describe("nextSeasonalChange", () => {
	const newYear = event("2026-12-30T16:00:00.000Z", "2027-01-02T16:00:00.000Z");
	const next = (iso: string, events = [newYear]) =>
		new Date(nextSeasonalChange(events, Date.parse(iso))).toISOString();

	test("is the start and the end of an event, to the minute", () => {
		expect(next("2026-12-30T15:59:59.000Z")).toBe("2026-12-30T16:00:00.000Z");
		expect(next("2027-01-02T00:00:00.000Z")).toBe("2027-01-02T16:00:00.000Z");
	});

	test("is the next UTC day in between, before and after", () => {
		expect(next("2026-12-29T23:00:00.000Z")).toBe("2026-12-30T00:00:00.000Z");
		expect(next("2026-12-30T16:00:00.000Z")).toBe("2026-12-31T00:00:00.000Z");
		expect(next("2026-12-31T23:59:59.000Z")).toBe("2027-01-01T00:00:00.000Z");
		expect(next("2027-01-02T16:00:00.000Z")).toBe("2027-01-03T00:00:00.000Z");
		expect(next("2026-12-31T00:00:00.000Z", [])).toBe(
			"2027-01-01T00:00:00.000Z"
		);
	});
});
