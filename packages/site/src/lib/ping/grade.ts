/**
 * Ping numbers: how a set of timed round trips becomes one reading, and what
 * that reading means for a player. Pure (bun-tested); the timing itself is in
 * `probe.ts`. Which addresses a browser may time is one shared rule,
 * `pingTarget` in @hype/contracts/servers.
 */

export type PingGrade = "great" | "good" | "fair" | "high";

/** Timed round trips per reading (after the warm-up one). */
export const PING_TRIES = 5;

/**
 * Readings in a row with no answer before a ping point counts as not
 * answering. Until then the page retries sooner and shows skeleton bars, not
 * an error: one lost reading is usually a blip (#942).
 */
export const PING_MISSES_BEFORE_DOWN = 3;

/** A good reading stays on screen this long while its ping point is silent. */
export const PING_LAST_GOOD_MS = 10 * 60_000;

export interface PingSummary {
	/** Mean difference between one try and the next, in ms. */
	jitter: number;
	/** The middle try (median), in ms: one slow or lucky try moves nothing. */
	ms: number;
	/** How many tries answered. */
	samples: number;
}

/** Upper limit of each grade in ms, best first. */
export const PING_LIMITS: readonly { grade: PingGrade; max: number }[] = [
	{ grade: "great", max: 50 },
	{ grade: "good", max: 100 },
	{ grade: "fair", max: 160 },
	{ grade: "high", max: Number.POSITIVE_INFINITY },
];

const GRADE_INFO: Record<
	PingGrade,
	{ bars: 1 | 2 | 3 | 4; label: string; note: string }
> = {
	fair: { bars: 2, label: "Playable", note: "Fine for most play." },
	good: { bars: 3, label: "Good", note: "Smooth for every class." },
	great: { bars: 4, label: "Great", note: "As close as it gets." },
	high: { bars: 1, label: "High", note: "Expect delay on hits." },
};

export function gradePing(ms: number): PingGrade {
	for (const { grade, max } of PING_LIMITS) {
		if (ms <= max) {
			return grade;
		}
	}
	return "high";
}

export const gradeInfo = (grade: PingGrade) => GRADE_INFO[grade];

function median(values: readonly number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2
		? (sorted[mid] ?? 0)
		: ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/** One reading from the tries that answered; null when none did. */
export function summarisePing(tries: readonly number[]): PingSummary | null {
	const ok = tries.filter((t) => Number.isFinite(t) && t >= 0);
	if (ok.length === 0) {
		return null;
	}
	let jitter = 0;
	for (let i = 1; i < ok.length; i += 1) {
		jitter += Math.abs((ok[i] ?? 0) - (ok[i - 1] ?? 0));
	}
	return {
		jitter: ok.length > 1 ? Math.round(jitter / (ok.length - 1)) : 0,
		ms: Math.max(1, Math.round(median(ok))),
		samples: ok.length,
	};
}
