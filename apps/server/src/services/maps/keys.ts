// Time keys and small shared helpers of the map database.
import type { ClientSession } from "mongoose";

export const DAY_MS = 86_400_000;
export const HOUR_SECONDS = 3600;
/** Days of the daily chart (oldest first). */
export const DAILY_DAYS = 90;
/** Days of the "last 30 days" window (today included). */
export const RECENT_DAYS = 30;

/** Mongo session option for a call that may run inside a transaction. */
export const opts = (session: ClientSession | null | undefined) =>
	session ? { session } : {};

/** UTC day key "YYYY-MM-DD". */
export const dayKey = (at: Date | number): string =>
	new Date(at).toISOString().slice(0, 10);

/** UTC month key "YYYY-MM". */
export const monthKey = (at: Date | number): string =>
	new Date(at).toISOString().slice(0, 7);

/** UTC midnight of the day of `at`. */
export const dayStart = (at: Date | number): Date =>
	new Date(Math.floor(new Date(at).getTime() / DAY_MS) * DAY_MS);

/** UTC midnight of a day key. */
export const dayAt = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

/** Day keys of the `count` days ending with the day of `now`, oldest first. */
export function lastDays(count: number, now: Date | number): string[] {
	const end = dayStart(now).getTime();
	return Array.from({ length: count }, (_, i) =>
		dayKey(end - (count - 1 - i) * DAY_MS)
	);
}

/** Month keys of the current and the previous UTC month (newest first). */
export function recentMonths(now: Date | number): string[] {
	const d = new Date(now);
	const prev = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
	return [monthKey(d), monthKey(prev)];
}

/** Lower-case BSP name: the key of every map record. */
export const mapKey = (name: string): string => name.trim().toLowerCase();
