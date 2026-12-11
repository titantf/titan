// UTC periods of the titles. Everything is UTC on the server's own clock: a
// daily title is held from 00:00 UTC to the next 00:00 UTC, a region owner
// title from Monday 00:00 UTC to the next Monday.
export const DAY_MS = 86_400_000;
export const WEEK_MS = 7 * DAY_MS;

const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/u;

/** "YYYY-MM-DD" of the UTC day of `at`. */
export const utcDayKey = (at: Date): string => at.toISOString().slice(0, 10);

/** 00:00 UTC of a day key. Throws on anything that is not a real UTC day. */
export function dayStart(day: string): Date {
	const start = new Date(`${day}T00:00:00.000Z`);
	if (
		!DAY_KEY_RE.test(day) ||
		Number.isNaN(start.getTime()) ||
		utcDayKey(start) !== day
	) {
		throw new RangeError(`Not a UTC day: ${day}`);
	}
	return start;
}

export const isDayKey = (day: string): boolean => {
	try {
		dayStart(day);
		return true;
	} catch {
		return false;
	}
};

export interface Period {
	/** Exclusive end. */
	end: Date;
	/** Key of the first UTC day. */
	key: string;
	start: Date;
}

/** The UTC day with this key. */
export function dayPeriod(day: string): Period {
	const start = dayStart(day);
	return { end: new Date(start.getTime() + DAY_MS), key: day, start };
}

export const addDays = (day: string, days: number): string =>
	utcDayKey(new Date(dayStart(day).getTime() + days * DAY_MS));

/** Key of the Monday (UTC) of the week `at` is in. */
export function weekStartKey(at: Date): string {
	const day = dayStart(utcDayKey(at));
	// getUTCDay: Sunday 0 … Saturday 6. Days since Monday: Monday 0 … Sunday 6.
	const sinceMonday = (day.getUTCDay() + 6) % 7;
	return utcDayKey(new Date(day.getTime() - sinceMonday * DAY_MS));
}

export const isMonday = (day: string): boolean =>
	dayStart(day).getUTCDay() === 1;

/** The UTC week that starts on this Monday. */
export function weekPeriod(monday: string): Period {
	const start = dayStart(monday);
	if (start.getUTCDay() !== 1) {
		throw new RangeError(`Not a Monday: ${monday}`);
	}
	return { end: new Date(start.getTime() + WEEK_MS), key: monday, start };
}

/** The seven day keys of a week, Monday first. */
export const weekDays = (monday: string): string[] =>
	Array.from({ length: 7 }, (_, i) => addDays(monday, i));
