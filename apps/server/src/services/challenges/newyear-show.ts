// When a player can have been at an hourly New Year fireworks show (#1684): the
// 27 midnights go round the world from UTC+14 (31 December, 10:00 UTC) to
// UTC-12 (1 January, 12:00 UTC), one on every full hour
// (titan-seasonal/newyear_pure.sp). The game counts players for ten minutes
// after each; the rest of the quarter is for its counters to arrive.
import { NEWYEAR_SHOW } from "./mode-modules";

const HOUR_MS = 3_600_000;
const COUNTS_MS = 15 * 60_000;
const FIRST_ZONE = 14;
const LAST_ZONE = -12;

/** Does the time from `from` to `to` touch the first quarter of a show's hour? */
function touchesShow(from: Date, to: Date): boolean {
	const end = to.getTime();
	const near = new Date(end + 7 * 24 * HOUR_MS);
	const newYear = Date.UTC(near.getUTCFullYear(), 0, 1);
	const first = newYear - FIRST_ZONE * HOUR_MS;
	// The last show that began by then: any earlier one was over before it.
	const last = Math.min(
		FIRST_ZONE - LAST_ZONE,
		Math.floor((end - first) / HOUR_MS)
	);
	const start = Math.min(from.getTime(), end);
	return last >= 0 && start < first + last * HOUR_MS + COUNTS_MS;
}

/** Is `at` in the first quarter of an hour after one of the 27 midnights? */
export const isNewYearShowTime = (at: Date): boolean => touchesShow(at, at);

/**
 * Can progress of this objective have happened from `from` to `at`? Any time,
 * but for the shows. The two are far apart when a server could not reach the
 * API for long and put its waiting counters together (titan-api
 * outbox_upkeep.sp): the show is then somewhere in between.
 */
export const countsAtTime = (module: string, at: Date, from = at): boolean =>
	module !== NEWYEAR_SHOW || touchesShow(from, at);
