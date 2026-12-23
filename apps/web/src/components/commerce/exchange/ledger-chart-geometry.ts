// Geometry of the ledger chart (./ledger-chart.tsx): the balance line, the
// in and out bars and the axis ticks, in a 1000 x 1000 box the SVG stretches.
// No imports from client modules, so it is unit-tested with `bun test`.
import type { LedgerChartDay, LedgerCurrency } from "@hype/contracts/ledger";
import { compactNumber, fullNumber } from "@hype/contracts/number-format";

export interface ChartScale {
	hi: number;
	lo: number;
	ticks: number[];
}

export interface LedgerChartGeometry {
	/** Closed path under the line. */
	area: string;
	/** Half the width of one day's bar, as a share of the plot. */
	barHalf: number;
	/** Per day: what came in, as a share of the busiest day (0..1). */
	ins: number[];
	line: string;
	/** Per day: what went out, as a share of the busiest day (0..1). */
	outs: number[];
	scale: ChartScale;
	/** Centre of each day, 0 (left) .. 1 (right). */
	xs: number[];
	/** Balance of each day, 0 (top) .. 1 (bottom). */
	ys: number[];
}

const STEPS = [1, 2, 2.5, 5, 10];

/** Round gridlines around `min`..`max` (whole numbers, about `count` steps). */
export function niceScale(min: number, max: number, count = 4): ChartScale {
	let lo = Math.min(min, max);
	let hi = Math.max(min, max);
	if (hi === lo) {
		const pad = Math.max(1, Math.abs(hi) * 0.1);
		lo = min >= 0 ? Math.max(0, lo - pad) : lo - pad;
		hi += pad;
	}
	const raw = (hi - lo) / count;
	const magnitude = 10 ** Math.floor(Math.log10(raw));
	// 2.5 only from 10 up: a step of 2.5 would put fractions on the axis.
	const fits = (s: number) =>
		s * magnitude >= raw && Number.isInteger(s * magnitude);
	const step = Math.max(1, (STEPS.find(fits) ?? 10) * magnitude);
	const first = Math.floor(lo / step) * step;
	const last = Math.ceil(hi / step) * step;
	const ticks: number[] = [];
	for (let at = first; at <= last + step / 2; at += step) {
		ticks.push(Math.round(at * 100) / 100);
	}
	return { hi: last, lo: first, ticks };
}

const coord = (n: number) => (n * 1000).toFixed(1);

export function ledgerGeometry(days: LedgerChartDay[]): LedgerChartGeometry {
	const count = Math.max(days.length, 1);
	const balances = days.length ? days.map((d) => d.balance) : [0];
	const scale = niceScale(Math.min(...balances), Math.max(...balances));
	const span = Math.max(scale.hi - scale.lo, 1);
	const xs = days.map((_, i) => (i + 0.5) / count);
	const ys = days.map((d) => 1 - (d.balance - scale.lo) / span);
	const points = xs.map((x, i) => `${coord(x)},${coord(ys[i] ?? 1)}`);
	const line = points.length ? `M${points.join("L")}` : "";
	const area = points.length
		? `${line}L${coord(xs.at(-1) ?? 1)},1000L${coord(xs[0] ?? 0)},1000Z`
		: "";
	const busiest = Math.max(1, ...days.map((d) => Math.max(d.in, d.out)));
	return {
		area,
		barHalf: 0.35 / count,
		ins: days.map((d) => d.in / busiest),
		line,
		outs: days.map((d) => d.out / busiest),
		scale,
		xs,
		ys,
	};
}

/** Index of the day whose centre is nearest to `at` (0..1). */
export function nearestIndex(xs: number[], at: number): number {
	let best = 0;
	for (let i = 1; i < xs.length; i += 1) {
		if (Math.abs((xs[i] ?? 0) - at) < Math.abs((xs[best] ?? 0) - at)) {
			best = i;
		}
	}
	return best;
}

const DAY_LABEL = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
});

/** "3 Dec" for "2026-12-03" (a date, the same in every zone). */
export const dayLabel = (date: string): string =>
	DAY_LABEL.format(new Date(`${date}T00:00:00Z`));

/** About `max` evenly spaced date labels, always ending at the last day. */
export function dateTicks(
	days: LedgerChartDay[],
	xs: number[],
	max = 5
): { label: string; x: number }[] {
	if (days.length === 0) {
		return [];
	}
	const every = Math.max(1, Math.ceil(days.length / max));
	const ticks: { label: string; x: number }[] = [];
	for (let i = days.length - 1; i >= 0; i -= every) {
		ticks.unshift({ label: dayLabel(days[i]?.date ?? ""), x: xs[i] ?? 0 });
	}
	return ticks;
}

/**
 * Gridline labels: "$12" / "$1.2K" for credits, "1.2K" for the rest. When
 * the short form would print two lines alike (a big balance that barely
 * moved), every line gets the full number instead.
 */
export function axisLabels(
	currency: LedgerCurrency,
	ticks: number[]
): string[] {
	const write = (format: (value: number) => string) =>
		ticks.map((tick) =>
			currency === "credits" ? `$${format(tick / 100)}` : format(tick)
		);
	const short = write(compactNumber);
	return new Set(short).size === short.length ? short : write(fullNumber);
}
