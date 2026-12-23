import {
	ADMIN_OVERVIEW_RANGE_DAYS,
	type AdminOverviewRange,
	type OverviewKpi,
} from "@hype/contracts/admin-overview";
import { fullNumber } from "@hype/contracts/number-format";

// A day of the series is a date on the viewer's clock, written as its UTC midnight.
const SHORT_DAY = new Intl.DateTimeFormat("en", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
});
const LONG_DAY = new Intl.DateTimeFormat("en", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	weekday: "short",
	year: "numeric",
});

const dateOf = (day: string) => new Date(`${day}T00:00:00Z`);

/** "Dec 3" for an axis tick. */
export const shortDay = (day: string): string => SHORT_DAY.format(dateOf(day));

/** "Thu, Dec 3, 2026" for a tooltip. */
export const longDay = (day: string): string => LONG_DAY.format(dateOf(day));

/** "the last 30 days" */
export const rangeText = (range: AdminOverviewRange): string =>
	`the last ${ADMIN_OVERVIEW_RANGE_DAYS[range]} days`;

/** An SVG id from React's useId (which may hold characters url() breaks on). */
const NOT_ID = /[^a-zA-Z0-9_-]/g;
export const svgId = (reactId: string): string => reactId.replace(NOT_ID, "");

/** Grid lines: horizontal only, 8% foreground. */
export const GRID = {
	stroke: "var(--foreground)",
	strokeOpacity: 0.08,
	vertical: false,
} as const;

export interface Delta {
	/** Whole percent, signed; null when there is nothing to compare with. */
	percent: number | null;
	text: string;
}

/** Change against the range before, as "+12%", "-5%" or "0%". */
export function deltaOf(kpi: OverviewKpi): Delta {
	if (kpi.previous === null || kpi.previous <= 0) {
		return { percent: null, text: "" };
	}
	const percent = Math.round(((kpi.value - kpi.previous) / kpi.previous) * 100);
	const sign = percent > 0 ? "+" : "";
	return { percent, text: `${sign}${fullNumber(percent)}%` };
}

/** Highest value of `key` and its day, for chart summaries. */
export function peakOf<T extends { day: string }>(
	rows: readonly T[],
	value: (row: T) => number
): { day: string; value: number } | null {
	let best: { day: string; value: number } | null = null;
	for (const row of rows) {
		const v = value(row);
		if (v > 0 && (best === null || v > best.value)) {
			best = { day: row.day, value: v };
		}
	}
	return best;
}
