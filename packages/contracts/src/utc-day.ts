/**
 * UTC days and weeks, shared by the arcade games: a daily check-in resets at
 * 00:00 UTC, a weekly cap on Monday 00:00 UTC. The server passes its own
 * clock. Zod free: client bundles import it.
 */

export const DAY_MS = 86_400_000;

/** UTC day key, `YYYY-MM-DD`. */
export const utcDay = (now: Date): string => now.toISOString().slice(0, 10);

/**
 * A moment on the day of a whole-day event. It is saved as midnight where its
 * maker lives, which is often another UTC day (Singapore: 16:00 UTC the day
 * before), so its noon tells the date.
 */
export const wholeDayNoon = (startAt: Date | string): Date =>
	new Date(new Date(startAt).getTime() + DAY_MS / 2);

/** Start of the UTC week (Monday 00:00 UTC) holding `now`. */
export function utcWeekStart(now: Date): Date {
	const day = Math.floor(now.getTime() / DAY_MS);
	// 1 Jan 1970 was a Thursday: day 4 of a Monday-first week.
	const mondayOffset = (day + 3) % 7;
	return new Date((day - mondayOffset) * DAY_MS);
}

/** UTC week key: the Monday it starts on, `YYYY-MM-DD`. */
export const utcWeek = (now: Date): string => utcDay(utcWeekStart(now));

/** When the UTC week holding `now` ends. */
export const utcWeekResetsAt = (now: Date): Date =>
	new Date(utcWeekStart(now).getTime() + 7 * DAY_MS);

/** 00:00 UTC of the day after `now`. */
export const nextUtcDay = (now: Date): Date =>
	new Date((Math.floor(now.getTime() / DAY_MS) + 1) * DAY_MS);
