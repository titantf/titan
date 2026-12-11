// When a feed is checked next, and the bounds of one check. Pure functions.
import {
	NEWS_FEED_MAX_BYTES,
	NEWS_FEED_TIMEOUT_MS,
	NEWS_FETCH_CAP,
} from "@hype/contracts/news-limits";

const MINUTE_MS = 60_000;

/** The longest wait between two checks of a failing feed. */
export const MAX_BACKOFF_MS = 24 * 60 * MINUTE_MS;
/** A check holds its feed this long at most (fetch + posting). */
export const LEASE_MS = 2 * MINUTE_MS;
/** Bounds of one fetch. Security limits, not product settings. */
export const FEED_TIMEOUT_MS = NEWS_FEED_TIMEOUT_MS;
export const FEED_MAX_BYTES = NEWS_FEED_MAX_BYTES;
export const PICTURE_TIMEOUT_MS = 8000;
/** Items published longer ago than this are skipped as stale. */
export const STALE_AFTER_MS = 7 * 24 * 60 * MINUTE_MS;

/** "2026-12-01": the UTC day a daily cap counts in. */
export const utcDay = (at: Date): string => at.toISOString().slice(0, 10);

/**
 * Next check after a good one: one interval. After `failures` failed ones in
 * a row: interval times 2^failures (2x, 4x, 8x...), at most a day, and never
 * sooner than the source's own `Retry-After`. A small spread (up to 10% of
 * the wait, from `jitter` in [0, 1)) keeps many failing feeds apart.
 */
export function nextCheckAt(opts: {
	failures: number;
	intervalMinutes: number;
	jitter?: number;
	now: Date;
	retryAfterSeconds?: number;
}): Date {
	const base = opts.intervalMinutes * MINUTE_MS;
	let wait =
		opts.failures <= 0
			? base
			: Math.min(base * 2 ** Math.min(opts.failures, 10), MAX_BACKOFF_MS);
	if (opts.failures > 0) {
		wait += Math.floor(wait * 0.1 * (opts.jitter ?? 0));
		wait = Math.min(wait, MAX_BACKOFF_MS);
	}
	if (opts.retryAfterSeconds !== undefined) {
		wait = Math.max(
			wait,
			Math.min(opts.retryAfterSeconds * 1000, MAX_BACKOFF_MS)
		);
	}
	return new Date(opts.now.getTime() + wait);
}

/** How many new items may become posts now: the per-check and the daily cap. */
export function postBudget(opts: {
	dailyCap: number;
	postsToday: number;
}): number {
	return Math.max(0, Math.min(NEWS_FETCH_CAP, opts.dailyCap - opts.postsToday));
}
