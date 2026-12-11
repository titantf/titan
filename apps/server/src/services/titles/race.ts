// The running races: who is leading right now for the titles that move next.
// The ranked lists are shared by every viewer and kept for a minute.
import type { PlayerRegion } from "@hype/contracts/player-regions";
import type { DailyTitleId } from "@hype/contracts/titles-catalog";

import { cached, clearCache } from "../stats/cache";

import { utcDayKey, weekStartKey } from "./periods";
import type { RegionScored, Scored } from "./scores";
import { dailyScores, regionScores } from "./scores";

export const RACE_TTL_MS = 60_000;

/** Prefix of every cached title read (races, the page, the home band). */
export const TITLES_CACHE = "titles:";

/** Today's race for a daily title (the winner holds it tomorrow), best first. */
export function dailyRace(
	titleId: DailyTitleId,
	now: Date = new Date()
): Promise<Scored[]> {
	const day = utcDayKey(now);
	return cached(`${TITLES_CACHE}race:${day}:${titleId}`, RACE_TTL_MS, () =>
		dailyScores(titleId, day, now)
	);
}

/** This week's region races (the winners own their region next week). */
export function regionRaces(
	now: Date = new Date()
): Promise<Map<PlayerRegion, RegionScored[]>> {
	const monday = weekStartKey(now);
	return cached(`${TITLES_CACHE}race:week:${monday}`, RACE_TTL_MS, () =>
		regionScores(monday, now)
	);
}

/** Forget the cached races and pages: after an award or a revoke. */
export function clearTitleRaces(): void {
	clearCache(TITLES_CACHE);
}
