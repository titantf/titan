/**
 * Price history of one market item: data shapes and the pure maths of the
 * chart (unit-tested; no React). The points come from
 * `GET /api/market/items/:id/history?range=7d|30d|all`
 * (`PriceHistory` in `@hype/contracts/market-exchange`).
 */

import { zonedFormat } from "@/lib/zone";

export const PRICE_RANGES = [
	{ label: "7 days", period: "in 7 days", value: "7d" },
	{ label: "30 days", period: "in 30 days", value: "30d" },
	{ label: "All", period: "all time", value: "all" },
] as const;
export type PriceRange = (typeof PRICE_RANGES)[number]["value"];

/** One bucket of sales: an hour in the week range, a day in the others. */
export interface PricePoint {
	/** Median sale price in the bucket, in cents. */
	median: number;
	/** Start of the bucket (ISO, UTC). */
	t: string;
	/** Items sold in the bucket. */
	volume: number;
}

export interface PriceHistory {
	points: PricePoint[];
	range: PriceRange;
}

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/** Width of one bucket of a range. */
export const bucketMs = (range: PriceRange) =>
	range === "7d" ? HOUR_MS : DAY_MS;

export interface PriceSummary {
	/** Change from the first to the last bucket, in percent (null: no base). */
	changePct: number | null;
	first: number;
	high: number;
	last: number;
	low: number;
	/** Items sold over the whole range. */
	volume: number;
}

export function percentChange(from: number, to: number): number | null {
	return from > 0 ? ((to - from) / from) * 100 : null;
}

export function summarize(points: PricePoint[]): PriceSummary | null {
	const [first] = points;
	const last = points.at(-1);
	if (!(first && last)) {
		return null;
	}
	const medians = points.map((p) => p.median);
	return {
		changePct: percentChange(first.median, last.median),
		first: first.median,
		high: Math.max(...medians),
		last: last.median,
		low: Math.min(...medians),
		volume: points.reduce((sum, p) => sum + p.volume, 0),
	};
}

/** "+4.2%", "−12%", "0%": one decimal under 10, none above. */
export function formatPercent(pct: number): string {
	const abs = Math.abs(pct);
	const digits = abs >= 10 ? 0 : 1;
	const rounded = Number(abs.toFixed(digits));
	if (rounded === 0) {
		return "0%";
	}
	return `${pct > 0 ? "+" : "−"}${rounded.toLocaleString("en-US", {
		maximumFractionDigits: digits,
	})}%`;
}

export type Trend = "down" | "flat" | "up";

export function trendOf(pct: number | null): Trend {
	if (pct === null || Math.abs(pct) < 0.05) {
		return "flat";
	}
	return pct > 0 ? "up" : "down";
}

const NICE_STEPS = [1, 2, 2.5, 5, 10];

/**
 * A price axis that holds `min`..`max` with round steps: about `count`
 * gridlines, never below zero, with air above and below the line.
 */
export function priceScale(
	min: number,
	max: number,
	count = 4
): { hi: number; lo: number; ticks: number[] } {
	const span = Math.max(max - min, Math.max(max, 1) * 0.04);
	const rough = span / Math.max(1, count - 1);
	const power = 10 ** Math.floor(Math.log10(rough));
	// Prices are whole cents, so the smallest step is one cent.
	const step = Math.max(
		1,
		Math.ceil((NICE_STEPS.find((s) => s * power >= rough) ?? 10) * power)
	);
	const lo = Math.max(0, Math.floor((min - span * 0.08) / step) * step);
	const hi = Math.ceil((max + span * 0.08) / step) * step;
	const ticks: number[] = [];
	for (let v = lo; v <= hi + step / 2; v += step) {
		ticks.push(Math.round(v));
	}
	return { hi, lo, ticks };
}

export interface ChartGeometry {
	/** Closed path under the line, in a 0..1000 square. */
	area: string;
	/** Half the width of one volume bar, as a fraction of the plot. */
	barHalf: number;
	/** Volume of each point as a fraction of the busiest bucket. */
	bars: number[];
	line: string;
	scale: { hi: number; lo: number; ticks: number[] };
	/** Fraction from the left edge of the plot, per point. */
	xs: number[];
	/** Fraction from the top edge of the plot, per point. */
	ys: number[];
}

const UNIT = 1000;
const at = (n: number) => (n * UNIT).toFixed(1);

/**
 * Geometry of the chart. Points sit on the x axis by their time, not by their
 * index, so hours or days without a sale show as a longer stretch of line.
 */
export function chartGeometry(
	points: PricePoint[],
	range: PriceRange
): ChartGeometry {
	if (points.length === 0) {
		return {
			area: "",
			barHalf: 0,
			bars: [],
			line: "",
			scale: { hi: 1, lo: 0, ticks: [] },
			xs: [],
			ys: [],
		};
	}
	const times = points.map((p) => Date.parse(p.t));
	const t0 = times[0] ?? 0;
	const span = Math.max((times.at(-1) ?? 0) - t0, 1);
	const medians = points.map((p) => p.median);
	const scale = priceScale(Math.min(...medians), Math.max(...medians));
	const height = Math.max(scale.hi - scale.lo, 1);
	const xs = points.length === 1 ? [0.5] : times.map((t) => (t - t0) / span);
	const ys = medians.map((m) => 1 - (m - scale.lo) / height);
	const peak = Math.max(1, ...points.map((p) => p.volume));
	const coords =
		points.length === 1
			? [`0,${at(ys[0] ?? 0)}`, `${UNIT},${at(ys[0] ?? 0)}`]
			: xs.map((x, i) => `${at(x)},${at(ys[i] ?? 0)}`);
	const line = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c}`).join(" ");
	return {
		area: coords.length ? `${line} L${UNIT},${UNIT} L0,${UNIT} Z` : "",
		barHalf: Math.min(0.02, (bucketMs(range) / span) * 0.36),
		bars: points.map((p) => p.volume / peak),
		line,
		scale,
		xs,
		ys,
	};
}

/** Index of the point closest to `x` (`xs` ascending). */
export function nearestIndex(xs: number[], x: number): number {
	let lo = 0;
	let hi = xs.length - 1;
	while (hi - lo > 1) {
		const mid = Math.floor((lo + hi) / 2);
		if ((xs[mid] ?? 0) <= x) {
			lo = mid;
		} else {
			hi = mid;
		}
	}
	return Math.abs((xs[hi] ?? 0) - x) < Math.abs((xs[lo] ?? 0) - x) ? hi : lo;
}

const DAY_LABEL = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
});
const MONTH_LABEL = new Intl.DateTimeFormat("en-US", {
	month: "short",
	timeZone: "UTC",
});
const MONTH_YEAR_LABEL = new Intl.DateTimeFormat("en-US", {
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});
const FULL_DAY_LABEL = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});
const HOUR_UTC_LABEL = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	hour: "numeric",
	month: "short",
	timeZone: "UTC",
});
const HOUR_VIEWER_LABEL = zonedFormat("en-US", {
	day: "numeric",
	hour: "numeric",
	month: "short",
});

/**
 * Name of one bucket: "Nov 29, 3 PM" for an hour, "Nov 29, 2026" for a day.
 * Hours are in UTC until the page has hydrated (`local`), so the server and
 * the browser print the same text; days are UTC days by definition.
 */
export function bucketLabel(
	t: string,
	range: PriceRange,
	local: boolean
): string {
	const date = new Date(t);
	if (range !== "7d") {
		return FULL_DAY_LABEL.format(date);
	}
	return local
		? HOUR_VIEWER_LABEL.format(date)
		: `${HOUR_UTC_LABEL.format(date)} UTC`;
}

export interface TimeTick {
	label: string;
	/** Fraction from the left edge of the plot. */
	x: number;
}

const DAY_STEPS = [1, 2, 5, 7, 14];
const MONTH_STEPS = [1, 2, 3, 6, 12, 24];

function monthTicks(t0: number, t1: number, max: number): TimeTick[] {
	const start = new Date(t0);
	const months: number[] = [];
	for (
		let m = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1);
		m <= t1;
		m = Date.UTC(new Date(m).getUTCFullYear(), new Date(m).getUTCMonth() + 1, 1)
	) {
		months.push(m);
	}
	const step =
		MONTH_STEPS.find((s) => Math.ceil(months.length / s) <= max) ?? 24;
	const withYear = t1 - t0 > 330 * DAY_MS;
	return months
		.filter((m) => new Date(m).getUTCMonth() % step === 0)
		.map((m) => ({
			label: (withYear && new Date(m).getUTCMonth() === 0
				? MONTH_YEAR_LABEL
				: MONTH_LABEL
			).format(m),
			x: (m - t0) / (t1 - t0),
		}));
}

/** Date labels under the chart: whole UTC days, or months on long ranges. */
export function timeTicks(points: PricePoint[], max = 6): TimeTick[] {
	const t0 = Date.parse(points[0]?.t ?? "");
	const t1 = Date.parse(points.at(-1)?.t ?? "");
	if (!(t1 > t0)) {
		return [];
	}
	const days = (t1 - t0) / DAY_MS;
	if (days > 75) {
		return monthTicks(t0, t1, max);
	}
	const step = DAY_STEPS.find((s) => days / s <= max) ?? 14;
	const ticks: TimeTick[] = [];
	// Count back from the newest day so "today" always has a label.
	const lastDay = Math.floor(t1 / DAY_MS) * DAY_MS;
	for (let day = lastDay; day >= t0; day -= step * DAY_MS) {
		ticks.unshift({ label: DAY_LABEL.format(day), x: (day - t0) / (t1 - t0) });
	}
	return ticks;
}
