import { describe, expect, test } from "bun:test";

import {
	DAY_MS,
	effectiveEnd,
	generateOccurrences,
	isAllDay,
	isLive,
	isStartingSoon,
	MAX_OCCURRENCES,
	overlaps,
	singaporeDay,
} from "./schedule";

const d = (iso: string) => new Date(iso);

describe("schedule", () => {
	test("all-day events (start == end) are live for 24h from start", () => {
		const e = {
			endAt: d("2026-01-10T00:00:00Z"),
			startAt: d("2026-01-10T00:00:00Z"),
		};
		expect(isAllDay(e)).toBe(true);
		expect(isLive(e, d("2026-01-10T12:00:00Z"))).toBe(true);
		expect(isLive(e, d("2026-01-11T00:00:00Z"))).toBe(false);
		expect(effectiveEnd(e).getTime() - e.startAt.getTime()).toBe(DAY_MS);
	});

	test("regular events are live between start and end", () => {
		const e = {
			endAt: d("2026-01-10T12:00:00Z"),
			startAt: d("2026-01-10T10:00:00Z"),
		};
		expect(isLive(e, d("2026-01-10T09:59:59Z"))).toBe(false);
		expect(isLive(e, d("2026-01-10T11:00:00Z"))).toBe(true);
		expect(isLive(e, d("2026-01-10T12:00:01Z"))).toBe(false);
	});

	test("starting soon = start within the next 3600 seconds", () => {
		const now = d("2026-01-10T10:00:00Z");
		expect(isStartingSoon({ startAt: d("2026-01-10T11:00:00Z") }, now)).toBe(
			true
		);
		expect(isStartingSoon({ startAt: d("2026-01-10T11:00:01Z") }, now)).toBe(
			false
		);
		expect(isStartingSoon({ startAt: d("2026-01-10T09:59:59Z") }, now)).toBe(
			false
		);
	});

	test("overlaps a range", () => {
		const e = {
			endAt: d("2026-01-12T00:00:00Z"),
			startAt: d("2026-01-10T00:00:00Z"),
		};
		expect(
			overlaps(e, d("2026-01-11T00:00:00Z"), d("2026-01-11T23:59:59Z"))
		).toBe(true);
		expect(
			overlaps(e, d("2026-01-13T00:00:00Z"), d("2026-01-14T00:00:00Z"))
		).toBe(false);
	});

	test("weekly recurrence keeps time and duration, stops at repeat end", () => {
		const occ = generateOccurrences(
			{ endAt: d("2026-01-05T20:00:00Z"), startAt: d("2026-01-05T18:00:00Z") },
			"week",
			d("2026-01-26T23:59:59Z")
		);
		expect(occ.map((o) => o.startAt.toISOString())).toEqual([
			"2026-01-12T18:00:00.000Z",
			"2026-01-19T18:00:00.000Z",
			"2026-01-26T18:00:00.000Z",
		]);
		expect(occ[0]?.endAt?.toISOString()).toBe("2026-01-12T20:00:00.000Z");
	});

	test("monthly recurrence clamps to short months", () => {
		const occ = generateOccurrences(
			{ endAt: d("2026-01-31T10:00:00Z"), startAt: d("2026-01-31T10:00:00Z") },
			"month",
			d("2026-04-30T23:59:59Z")
		);
		expect(occ.map((o) => o.startAt.toISOString().slice(0, 10))).toEqual([
			"2026-02-28",
			"2026-03-31",
			"2026-04-30",
		]);
	});

	test("a whole day repeats on its own date, not on the one UTC has at its midnight", () => {
		// 1 March 2026, a whole day, planned in Singapore.
		const at = d("2026-02-28T16:00:00Z");
		const root = { endAt: at, startAt: at };
		const starts = (interval: "month" | "year", end: string) =>
			generateOccurrences(root, interval, d(end)).map((o) =>
				o.startAt.toISOString()
			);
		expect(starts("month", "2026-05-01T15:59:59Z")).toEqual([
			"2026-03-31T16:00:00.000Z",
			"2026-04-30T16:00:00.000Z",
		]);
		expect(starts("year", "2027-12-31T15:59:59Z")).toEqual([
			"2027-02-28T16:00:00.000Z",
		]);
	});

	test("recurrence is capped (no DB flooding)", () => {
		const occ = generateOccurrences(
			{ endAt: null, startAt: d("2026-01-01T00:00:00Z") },
			"day",
			d("2030-01-01T00:00:00Z")
		);
		expect(occ.length).toBe(MAX_OCCURRENCES);
		expect(
			generateOccurrences({ startAt: d("2026-01-01") }, "none", d("2027-01-01"))
		).toEqual([]);
	});

	test("the Singapore day starts at 16:00 UTC", () => {
		expect(singaporeDay(d("2026-05-01T23:00:00Z"))).toEqual({
			end: d("2026-05-02T16:00:00Z"),
			slot: "2026-05-02",
			start: d("2026-05-01T16:00:00Z"),
		});
		expect(singaporeDay(d("2026-05-01T15:59:59Z")).slot).toBe("2026-05-01");
	});
});
