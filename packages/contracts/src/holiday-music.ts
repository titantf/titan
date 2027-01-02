/**
 * Which tune titan.tf plays by itself, by the date (titantf/titan#7070): the
 * Christmas medley from 1 December, and Auld Lang Syne from 31 December until
 * 8 January at 00:00 UTC, every year without a release. The song stays longer
 * than the rest of Christmas (./christmas-season). Zod free, for the browser.
 */
import { CHRISTMAS_START, type YearMoment } from "./christmas-season";

export type HolidayTune = "christmas" | "new-year";

/** The song takes over from the medley. */
export const NEW_YEAR_SONG_START: YearMoment = [11, 31, 0];
/** The first moment after the song, in the next year. */
export const NEW_YEAR_SONG_END: YearMoment = [0, 8, 0];

/** The tune at `now` (ms), or null for the rest of the year. */
export function holidayTuneAt(now: number): HolidayTune | null {
	const year = new Date(now).getUTCFullYear();
	if (
		now < Date.UTC(year, ...NEW_YEAR_SONG_END) ||
		now >= Date.UTC(year, ...NEW_YEAR_SONG_START)
	) {
		return "new-year";
	}
	return now >= Date.UTC(year, ...CHRISTMAS_START) ? "christmas" : null;
}

/** Milliseconds until the tune next changes, always more than 0. */
export function holidayTuneWait(now: number): number {
	const year = new Date(now).getUTCFullYear();
	const turns = [
		Date.UTC(year, ...NEW_YEAR_SONG_END),
		Date.UTC(year, ...CHRISTMAS_START),
		Date.UTC(year, ...NEW_YEAR_SONG_START),
		Date.UTC(year + 1, ...NEW_YEAR_SONG_END),
	];
	return Math.min(...turns.filter((turn) => turn > now)) - now;
}
