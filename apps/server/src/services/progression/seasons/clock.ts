// Season calendar: a season is one UTC calendar month (the 1st 00:00 UTC to
// the 1st of the next month), numbered contiguously from Season 1. A season's
// number at any instant follows from Season 1's start alone, so the XP hook
// never waits for the rollover job to create the next season's document.

/** Months since year 0 (January 2026 = 2026 * 12). */
export const monthIndex = (at: Date): number =>
	at.getUTCFullYear() * 12 + at.getUTCMonth();

/** Start (the 1st, 00:00 UTC) of the month with this index. */
export const monthStartOfIndex = (index: number): Date =>
	new Date(Date.UTC(Math.floor(index / 12), index % 12, 1));

/** Start of the UTC calendar month containing `at`. */
export const monthStart = (at: Date): Date => monthStartOfIndex(monthIndex(at));

export interface SeasonWindow {
	endsAt: Date;
	name: string;
	number: number;
	startsAt: Date;
}

export const seasonName = (number: number): string => `Season ${number}`;

/** Start and (exclusive) end of season `number`, given Season 1's start. */
export function seasonWindow(
	firstStartsAt: Date,
	number: number
): SeasonWindow {
	const index = monthIndex(firstStartsAt) + number - 1;
	return {
		endsAt: monthStartOfIndex(index + 1),
		name: seasonName(number),
		number,
		startsAt: monthStartOfIndex(index),
	};
}

/** Season number running at `at` (0 = before Season 1). */
export function seasonNumberAt(firstStartsAt: Date, at: Date): number {
	return Math.max(0, monthIndex(at) - monthIndex(firstStartsAt) + 1);
}
