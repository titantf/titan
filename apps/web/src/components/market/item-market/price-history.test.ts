import { describe, expect, test } from "bun:test";
import type { PricePoint } from "./price-history";
import {
	bucketLabel,
	chartGeometry,
	DAY_MS,
	formatPercent,
	nearestIndex,
	percentChange,
	priceScale,
	summarize,
	timeTicks,
	trendOf,
} from "./price-history";

const T0 = Date.UTC(2026, 10, 1);
const day = (d: number, median: number, volume = 1): PricePoint => ({
	median,
	t: new Date(T0 + d * DAY_MS).toISOString(),
	volume,
});

describe("summarize", () => {
	test("no points gives no summary", () => {
		expect(summarize([])).toBeNull();
	});

	test("first, last, high, low, volume and change", () => {
		expect(
			summarize([day(0, 1000, 2), day(1, 1400, 5), day(2, 1100, 1)])
		).toEqual({
			changePct: 10,
			first: 1000,
			high: 1400,
			last: 1100,
			low: 1000,
			volume: 8,
		});
	});
});

describe("percentChange and its text", () => {
	test("a zero base has no change", () => {
		expect(percentChange(0, 500)).toBeNull();
	});

	test("sign, one decimal under 10 and none above", () => {
		expect(formatPercent(4.24)).toBe("+4.2%");
		expect(formatPercent(-12.6)).toBe("−13%");
		expect(formatPercent(0.01)).toBe("0%");
	});

	test("tiny moves and missing data are flat", () => {
		expect(trendOf(null)).toBe("flat");
		expect(trendOf(0.01)).toBe("flat");
		expect(trendOf(3)).toBe("up");
		expect(trendOf(-3)).toBe("down");
	});
});

describe("priceScale", () => {
	test("holds the range with round steps and never goes below zero", () => {
		const { hi, lo, ticks } = priceScale(1180, 1320);
		expect(lo).toBeLessThanOrEqual(1180);
		expect(hi).toBeGreaterThanOrEqual(1320);
		expect(lo).toBeGreaterThanOrEqual(0);
		expect(ticks.length).toBeGreaterThanOrEqual(3);
		expect(ticks.length).toBeLessThanOrEqual(7);
		const steps = ticks.slice(1).map((t, i) => t - (ticks[i] ?? 0));
		expect(new Set(steps).size).toBe(1);
	});

	test("a flat price still gets a band around it", () => {
		const { hi, lo, ticks } = priceScale(500, 500);
		expect(hi).toBeGreaterThan(500);
		expect(lo).toBeLessThan(500);
		expect(new Set(ticks).size).toBe(ticks.length);
	});

	test("cheap items step in whole cents", () => {
		const { ticks } = priceScale(3, 5);
		expect(ticks.every(Number.isInteger)).toBe(true);
		expect(new Set(ticks).size).toBe(ticks.length);
	});
});

describe("chartGeometry", () => {
	test("no points is an empty chart", () => {
		expect(chartGeometry([], "30d").line).toBe("");
	});

	test("points sit by time, so a gap is a longer stretch", () => {
		const geo = chartGeometry(
			[day(0, 1000), day(1, 1100), day(4, 1200)],
			"30d"
		);
		expect(geo.xs).toEqual([0, 0.25, 1]);
		expect(geo.line.startsWith("M0.0,")).toBe(true);
		expect(geo.area.endsWith("Z")).toBe(true);
	});

	test("a higher price is higher on the plot and inside it", () => {
		const { ys } = chartGeometry([day(0, 1000), day(1, 1400)], "30d");
		expect(ys[1]).toBeLessThan(ys[0] ?? 0);
		for (const y of ys) {
			expect(y).toBeGreaterThan(0);
			expect(y).toBeLessThan(1);
		}
	});

	test("one point is a level line across the plot", () => {
		const geo = chartGeometry([day(0, 1000)], "30d");
		expect(geo.xs).toEqual([0.5]);
		expect(geo.line.split(" ")).toHaveLength(2);
	});

	test("bars are a share of the busiest bucket", () => {
		const geo = chartGeometry([day(0, 1000, 2), day(1, 1000, 8)], "30d");
		expect(geo.bars).toEqual([0.25, 1]);
	});
});

describe("nearestIndex", () => {
	const xs = [0, 0.25, 1];

	test("picks the closest point", () => {
		expect(nearestIndex(xs, 0.1)).toBe(0);
		expect(nearestIndex(xs, 0.2)).toBe(1);
		expect(nearestIndex(xs, 0.7)).toBe(2);
		expect(nearestIndex(xs, 5)).toBe(2);
	});

	test("one point is always picked", () => {
		expect(nearestIndex([0.5], 0.9)).toBe(0);
	});
});

describe("labels", () => {
	test("a day is named in full, an hour in UTC until hydrated", () => {
		const t = new Date(Date.UTC(2026, 10, 29, 15)).toISOString();
		expect(bucketLabel(t, "30d", false)).toBe("Nov 29, 2026");
		expect(bucketLabel(t, "7d", false)).toBe("Nov 29, 3 PM UTC");
	});

	test("a month of days gets a few date labels, the last on the newest day", () => {
		const points = Array.from({ length: 30 }, (_, d) => day(d, 1000));
		const ticks = timeTicks(points);
		expect(ticks.length).toBeGreaterThanOrEqual(3);
		expect(ticks.length).toBeLessThanOrEqual(7);
		expect(ticks.at(-1)).toEqual({ label: "Nov 30", x: 1 });
	});

	test("a year gets month labels, January with its year", () => {
		const points = Array.from({ length: 400 }, (_, d) => day(d - 399, 1000));
		const labels = timeTicks(points).map((t) => t.label);
		expect(labels.length).toBeLessThanOrEqual(7);
		expect(labels).toContain("Jan 2026");
	});

	test("fewer than two points has no labels", () => {
		expect(timeTicks([day(0, 1000)])).toEqual([]);
	});
});
