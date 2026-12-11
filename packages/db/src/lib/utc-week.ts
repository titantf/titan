// Titan's one clock is UTC. Every weekly boundary (lottery draw and lucky coin
// reset, community challenge week) is 00:00 UTC of a weekday, and every date a
// service prints for players or staff says "UTC". The old site ran on
// Asia/Singapore; that conversion now lives only in the import tool
// (packages/migrate/src/legacy-week.ts), where old rows are read.

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

export const WEEKDAY = {
	friday: 5,
	monday: 1,
	saturday: 6,
	sunday: 0,
	thursday: 4,
	tuesday: 2,
	wednesday: 3,
} as const;

/** A week that starts late is never shorter than this; it runs to the weekday after. */
export const MIN_WEEK_LEAD_MS = DAY_MS;

/** 00:00:00.000 UTC of the UTC day of `date`. */
export function startOfUtcDay(date: Date): Date {
	return new Date(
		Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
	);
}

/**
 * 00:00 UTC of the next `weekday` strictly after the UTC day of `from` (on
 * that weekday itself: a week later). When that is less than `minLeadMs`
 * away the following week is used, so a round that starts on the eve of its
 * weekday (after an outage, or the one round that started under the old
 * Singapore schedule) is not over within hours.
 */
export function nextUtcWeekday(
	from: Date,
	weekday: number,
	minLeadMs: number = MIN_WEEK_LEAD_MS
): Date {
	const midnight = startOfUtcDay(from).getTime();
	const delta = (weekday - from.getUTCDay() + 7) % 7 || 7;
	let at = midnight + delta * DAY_MS;
	if (at - from.getTime() < minLeadMs) {
		at += WEEK_MS;
	}
	return new Date(at);
}

const UTC_DATE_TIME = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	hour: "2-digit",
	hourCycle: "h23",
	minute: "2-digit",
	month: "short",
	timeZone: "UTC",
	weekday: "short",
	year: "numeric",
});

/** "Sun, 1 Nov 2026, 00:00 UTC": how services print a time in announcements and messages. */
export function formatUtcDateTime(date: Date): string {
	return `${UTC_DATE_TIME.format(date)} UTC`;
}
