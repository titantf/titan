// Copied from `item-market/price-history.ts` (the market item page, not on
// main yet): only the three helpers the trend chip needs. Delete this file
// when the branches merge and import from `item-market/price-history`.

export function percentChange(from: number, to: number): number | null {
	return from > 0 ? ((to - from) / from) * 100 : null;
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
