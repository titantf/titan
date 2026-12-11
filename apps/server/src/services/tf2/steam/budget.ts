// The site's own budget of Steam Web API calls. Steam allows a key 100,000
// calls a day; every call the Steam module makes (a backpack, a profile name)
// first takes one from this budget, so no amount of traffic can burn the
// key's allowance. Counted in fixed windows: a day and a minute. In
// production the windows live in MongoDB (shared by every server process);
// tests count in memory.

import { MemoryRateLimitStore } from "../../../lib/memory-rate-limit";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** Steam's own limit per key and day (steamcommunity.com/dev/apiterms). */
export const STEAM_DAILY_CALL_LIMIT = 100_000;
/** The most calls a day the site makes: a fifth of Steam's allowance. */
export const DEFAULT_DAILY_BUDGET = 20_000;
/** The most calls in one minute, so a burst cannot spend the day at once. */
export const DEFAULT_MINUTE_BUDGET = 60;

export interface SteamBudget {
	/**
	 * Takes one call from the budget. Null when the call may go ahead, else
	 * when the budget has room again.
	 */
	take: () => Promise<Date | null>;
}

/** One hit on a fixed window: the hits so far, this one included, and its end. */
export type WindowHit = (
	key: string,
	windowMs: number
) =>
	| Promise<{ count: number; resetAt: number }>
	| {
			count: number;
			resetAt: number;
	  };

export interface SteamBudgetOptions {
	hit: WindowHit;
	perDay?: number;
	perMinute?: number;
}

export function createSteamBudget({
	hit,
	perDay = DEFAULT_DAILY_BUDGET,
	perMinute = DEFAULT_MINUTE_BUDGET,
}: SteamBudgetOptions): SteamBudget {
	// The minute first: a call it refuses does not count against the day.
	const windows = [
		{ key: "tf2.steam.budget.minute", max: perMinute, windowMs: MINUTE_MS },
		{ key: "tf2.steam.budget.day", max: perDay, windowMs: DAY_MS },
	];
	return {
		async take() {
			for (const { key, max, windowMs } of windows) {
				// biome-ignore lint/performance/noAwaitInLoops: the day is only counted when the minute has room
				const { count, resetAt } = await hit(key, windowMs);
				if (count > max) {
					return new Date(resetAt);
				}
			}
			return null;
		},
	};
}

/** A budget counted in this process only (tests, tools). */
export function createMemoryBudget(
	options: Omit<SteamBudgetOptions, "hit"> & { now?: () => number } = {}
): SteamBudget {
	const store = new MemoryRateLimitStore();
	const now = options.now ?? Date.now;
	return createSteamBudget({
		...options,
		hit: (key, windowMs) => store.hit(key, windowMs, now()),
	});
}
