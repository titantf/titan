// The maths of the price history: medians, UTC buckets, the weekly change.
import { describe, expect, test } from "bun:test";

import {
	bucketize,
	DAY_MS,
	HOUR_MS,
	median,
	percentChange,
	startOfUtcDay,
	summarizeSales,
} from "./price-math";

const at = (iso: string) => Date.parse(iso);

describe("median", () => {
	test("odd and even counts, unsorted input, whole cents", () => {
		expect(median([])).toBeNull();
		expect(median([700])).toBe(700);
		expect(median([900, 100, 500])).toBe(500);
		expect(median([100, 200, 300, 1000])).toBe(250);
		// The mean of the two middle prices rounds half up to a cent.
		expect(median([100, 101])).toBe(101);
		expect(median([1, 2, 2, 400])).toBe(2);
	});

	test("does not reorder its input", () => {
		const prices = [3, 1, 2];
		median(prices);
		expect(prices).toEqual([3, 1, 2]);
	});
});

describe("buckets", () => {
	test("hours and days are cut in UTC", () => {
		const sales = [
			{ at: at("2026-11-30T23:59:59.999Z"), price: 100 },
			{ at: at("2026-12-01T00:00:00.000Z"), price: 300 },
			{ at: at("2026-12-01T00:59:00.000Z"), price: 500 },
			{ at: at("2026-12-01T01:00:00.000Z"), price: 700 },
		];
		const hours = bucketize(sales, HOUR_MS);
		expect(hours.map((b) => new Date(b.t).toISOString())).toEqual([
			"2026-11-30T23:00:00.000Z",
			"2026-12-01T00:00:00.000Z",
			"2026-12-01T01:00:00.000Z",
		]);
		expect(hours[1]).toEqual({
			count: 2,
			high: 500,
			low: 300,
			median: 400,
			t: at("2026-12-01T00:00:00.000Z"),
		});
		const days = bucketize(sales, DAY_MS);
		expect(days.map((b) => [new Date(b.t).toISOString(), b.count])).toEqual([
			["2026-11-30T00:00:00.000Z", 1],
			["2026-12-01T00:00:00.000Z", 3],
		]);
		expect(days[1]?.median).toBe(500);
		expect(days[1]?.low).toBe(300);
		expect(days[1]?.high).toBe(700);
	});

	test("oldest first whatever the input order, empty buckets left out", () => {
		const buckets = bucketize(
			[
				{ at: at("2026-12-01T10:30:00Z"), price: 5 },
				{ at: at("2026-12-01T03:10:00Z"), price: 9 },
			],
			HOUR_MS
		);
		expect(buckets.map((b) => b.median)).toEqual([9, 5]);
		expect(bucketize([], HOUR_MS)).toEqual([]);
	});

	test("start of a UTC day", () => {
		expect(
			new Date(startOfUtcDay(at("2026-12-01T17:45:00Z"))).toISOString()
		).toBe("2026-12-01T00:00:00.000Z");
	});
});

describe("change and summary", () => {
	test("percent change keeps one decimal and needs a base", () => {
		expect(percentChange(400, 410)).toBe(2.5);
		expect(percentChange(300, 200)).toBe(-33.3);
		expect(percentChange(500, 500)).toBe(0);
		expect(percentChange(null, 500)).toBeNull();
		expect(percentChange(500, null)).toBeNull();
		expect(percentChange(0, 500)).toBeNull();
	});

	test("24 hours, 7 days and the week before", () => {
		const now = at("2026-12-01T12:00:00Z");
		const sales = [
			// Last 24 hours.
			{ at: now - HOUR_MS, price: 600 },
			{ at: now - 2 * HOUR_MS, price: 400 },
			// Exactly 24 hours ago is outside the day, inside the week.
			{ at: now - DAY_MS, price: 1000 },
			{ at: now - 3 * DAY_MS, price: 500 },
			// Exactly 7 days ago belongs to the week before.
			{ at: now - 7 * DAY_MS, price: 200 },
			{ at: now - 10 * DAY_MS, price: 300 },
			// Older than 14 days: ignored.
			{ at: now - 15 * DAY_MS, price: 9999 },
		];
		expect(summarizeSales(sales, now)).toEqual({
			// Median of the week (400, 500, 600, 1000) is 550; before it 250.
			change7dPct: 120,
			median7d: 550,
			median24h: 500,
			volume7d: 4,
			volume24h: 2,
		});
	});

	test("no sales, or none in the week before", () => {
		const now = at("2026-12-01T12:00:00Z");
		expect(summarizeSales([], now)).toEqual({
			change7dPct: null,
			median7d: null,
			median24h: null,
			volume7d: 0,
			volume24h: 0,
		});
		expect(
			summarizeSales([{ at: now - 2 * DAY_MS, price: 300 }], now)
		).toMatchObject({ change7dPct: null, median7d: 300, median24h: null });
	});
});
