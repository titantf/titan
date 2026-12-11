// The guild clocks, all UTC: the day (daily reset 00:00, same as the daily
// contracts on main), the week (Monday 00:00 to the next Monday, same as
// weekly contracts, community goals and seasons) and the calendar month (the
// monthly race). No imports (zod-free).

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
export const WEEK_MS = 7 * DAY_MS;

/** 00:00 UTC of the day `ms` is in (the daily reset before it). */
export const dayStart = (ms: number): number =>
	Math.floor(ms / DAY_MS) * DAY_MS;

/** The next daily reset after `ms` (00:00 UTC tomorrow). */
export const nextDailyReset = (ms: number): number => dayStart(ms) + DAY_MS;

/** First instant of the calendar month (UTC) `ms` is in: the race starts. */
export const monthStart = (ms: number): number => {
	const d = new Date(ms);
	return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
};

/** First instant of the next calendar month (UTC): the race ends. */
export const monthEnd = (ms: number): number => {
	const d = new Date(ms);
	return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
};

/** 1 Jan 1970 was a Thursday; the first Monday 00:00 UTC is 4 days later. */
const FIRST_MONDAY_MS = 4 * DAY_MS;

/** Monday 00:00 UTC of the week `ms` is in. */
export const weekStart = (ms: number): number =>
	Math.floor((ms - FIRST_MONDAY_MS) / WEEK_MS) * WEEK_MS + FIRST_MONDAY_MS;

export const weekEnd = (ms: number): number => weekStart(ms) + WEEK_MS;

/** ISO week number (week 1 has the year's first Thursday). */
export function weekNumber(ms: number): number {
	const thursday = weekStart(ms) + 3 * DAY_MS;
	const year = new Date(thursday).getUTCFullYear();
	const firstThursday = weekStart(Date.UTC(year, 0, 4)) + 3 * DAY_MS;
	return Math.round((thursday - firstThursday) / WEEK_MS) + 1;
}

export const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** 0 for Monday to 6 for Sunday (UTC). */
export const dayOfWeek = (ms: number): number =>
	Math.floor((ms - weekStart(ms)) / DAY_MS);

/** Share of the week that has passed, 0 to 1. */
export const weekShare = (ms: number): number => (ms - weekStart(ms)) / WEEK_MS;

/**
 * Time left, two largest units, cut down and never rounded up:
 * "3 d 4 h", "5 h 12 min", "42 min". Zero or less is "0 min".
 */
export function formatLeft(ms: number): string {
	const minutes = Math.max(0, Math.floor(ms / 60_000));
	const days = Math.floor(minutes / 1440);
	const hours = Math.floor((minutes % 1440) / 60);
	const rest = minutes % 60;
	if (days > 0) {
		return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
	}
	if (hours > 0) {
		return rest > 0 ? `${hours} h ${rest} min` : `${hours} h`;
	}
	return `${rest} min`;
}

const WHEN = new Intl.DateTimeFormat("en-US", {
	hour: "numeric",
	minute: "2-digit",
	weekday: "short",
});

/** "Mon, 8:00 AM" in the viewer's time zone (browser only: see LocalWhen). */
export const formatWhen = (ms: number): string => WHEN.format(new Date(ms));
