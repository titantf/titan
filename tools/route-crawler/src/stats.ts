/** Nearest-rank percentile (p in 0..100) of the samples; NaN when empty. */
export function percentile(samples: number[], p: number): number {
	if (samples.length === 0) {
		return Number.NaN;
	}
	const sorted = [...samples].sort((a, b) => a - b);
	const rank = Math.ceil((p / 100) * sorted.length);
	return sorted[Math.min(Math.max(rank, 1), sorted.length) - 1] ?? Number.NaN;
}

export const round = (ms: number) =>
	Number.isFinite(ms) ? Math.round(ms) : ms;
