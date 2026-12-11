// The maths of the price history: medians, UTC buckets and the weekly change.
// Pure (no database, no clock of its own), so every rule is unit-tested.

export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/** One sale as the maths needs it: when (ms since epoch) and for how much. */
export interface SalePoint {
	at: number;
	/** Cents. */
	price: number;
}

/** Sales of one hour or one UTC day. */
export interface SaleBucket {
	count: number;
	high: number;
	low: number;
	median: number;
	/** Start of the bucket, ms since epoch (UTC). */
	t: number;
}

/**
 * Median of prices in whole cents. With an even number of sales it is the
 * mean of the two middle prices, rounded half up to a cent. Null when empty.
 */
export function median(prices: readonly number[]): number | null {
	if (prices.length === 0) {
		return null;
	}
	const sorted = [...prices].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	const upper = sorted[mid] ?? 0;
	if (sorted.length % 2 === 1) {
		return upper;
	}
	return Math.round(((sorted[mid - 1] ?? 0) + upper) / 2);
}

/** Start of the bucket `at` falls in. Epoch time is UTC, so are the buckets. */
export const bucketStart = (at: number, unitMs: number): number =>
	Math.floor(at / unitMs) * unitMs;

export const startOfUtcDay = (at: number): number => bucketStart(at, DAY_MS);

/** Group sales into buckets of `unitMs`, oldest first. Empty buckets are left out. */
export function bucketize(
	sales: readonly SalePoint[],
	unitMs: number
): SaleBucket[] {
	const groups = new Map<number, number[]>();
	for (const sale of sales) {
		const t = bucketStart(sale.at, unitMs);
		const prices = groups.get(t);
		if (prices) {
			prices.push(sale.price);
		} else {
			groups.set(t, [sale.price]);
		}
	}
	return [...groups]
		.sort(([a], [b]) => a - b)
		.map(([t, prices]) => ({
			count: prices.length,
			high: Math.max(...prices),
			low: Math.min(...prices),
			median: median(prices) ?? 0,
			t,
		}));
}

/** Change from `from` to `to` in percent, one decimal. Null without a base. */
export function percentChange(
	from: number | null,
	to: number | null
): number | null {
	if (from === null || to === null || from <= 0) {
		return null;
	}
	return Math.round(((to - from) / from) * 1000) / 10;
}

export interface SalesSummary {
	change7dPct: number | null;
	median7d: number | null;
	median24h: number | null;
	volume7d: number;
	volume24h: number;
}

/**
 * The numbers of an item at `now` from its sales of the last 14 days.
 * A window is half open: the last 24 hours are `now - 24 h < at <= now`.
 * The weekly change compares the median of the last 7 days with the median
 * of the 7 days before; it is null when either week has no sale.
 */
export function summarizeSales(
	sales: readonly SalePoint[],
	now: number
): SalesSummary {
	const within = (from: number, to: number) =>
		sales.filter((s) => s.at > from && s.at <= to).map((s) => s.price);
	const day = within(now - DAY_MS, now);
	const week = within(now - 7 * DAY_MS, now);
	const weekBefore = within(now - 14 * DAY_MS, now - 7 * DAY_MS);
	const median7d = median(week);
	return {
		change7dPct: percentChange(median(weekBefore), median7d),
		median7d,
		median24h: median(day),
		volume7d: week.length,
		volume24h: day.length,
	};
}
