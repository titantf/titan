// Pure date helpers for events: all-day / live rules, recurrence generation and
// range overlap. No DB access (unit-tested in schedule.test.ts).
import { wholeDayNoon } from "@hype/contracts/utc-day";
import type { EventRepeatInterval } from "@hype/db";

import { zoneOffsetMinutes } from "../game/core/zone";

const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/** Hard cap on generated occurrences of a series (legacy had none → DB flooding). */
export const MAX_OCCURRENCES = 200;
/** A series may not repeat further than this after its first start. */
export const MAX_REPEAT_SPAN_MS = 2 * 366 * DAY_MS;

export interface EventTimes {
	endAt?: Date | null;
	startAt: Date;
}

/** Legacy convention: `start == end` marks an all-day event. */
export const isAllDay = (e: EventTimes): boolean =>
	!!e.endAt && e.endAt.getTime() === e.startAt.getTime();

/**
 * Effective end of an event: all-day events cover 24h from their start;
 * events without an end (legacy `end = 0`) are treated as instantaneous.
 */
export function effectiveEnd(e: EventTimes): Date {
	if (isAllDay(e)) {
		return new Date(e.startAt.getTime() + DAY_MS);
	}
	return e.endAt ?? e.startAt;
}

/** Mongo clauses for "has not ended at `now`" (mirrors `effectiveEnd`). */
export const notEnded = (now: Date): Record<string, unknown>[] => [
	{ endAt: { $gte: now } },
	{ startAt: { $gte: now } },
	// All-day events (end == start) cover 24 hours from their start.
	{
		$expr: { $eq: ["$endAt", "$startAt"] },
		startAt: { $gte: new Date(now.getTime() - DAY_MS) },
	},
];

/** Live: now within [start, end], or an all-day event on its day. */
export function isLive(e: EventTimes, now = new Date()): boolean {
	const t = now.getTime();
	const start = e.startAt.getTime();
	if (isAllDay(e)) {
		return t >= start && t < start + DAY_MS;
	}
	return !!e.endAt && t >= start && t <= e.endAt.getTime();
}

/** Starting soon: `start - now` between 0 and 3600 seconds (legacy rule). */
export function isStartingSoon(e: EventTimes, now = new Date()): boolean {
	const diff = e.startAt.getTime() - now.getTime();
	return diff >= 0 && diff <= HOUR_MS;
}

/** Overlap of an event with [from, to] (inclusive). */
export const overlaps = (e: EventTimes, from: Date, to: Date): boolean =>
	e.startAt.getTime() <= to.getTime() &&
	effectiveEnd(e).getTime() >= from.getTime();

function addInterval(
	base: Date,
	interval: Exclude<EventRepeatInterval, "none">,
	k: number
): Date {
	const d = new Date(base.getTime());
	switch (interval) {
		case "day":
			return new Date(base.getTime() + k * DAY_MS);
		case "week":
			return new Date(base.getTime() + k * 7 * DAY_MS);
		case "month": {
			const day = d.getUTCDate();
			d.setUTCDate(1);
			d.setUTCMonth(d.getUTCMonth() + k);
			// Clamp to the last day of short months (31st → 30th/28th).
			const last = new Date(
				Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)
			).getUTCDate();
			d.setUTCDate(Math.min(day, last));
			return d;
		}
		case "year": {
			const month = d.getUTCMonth();
			d.setUTCFullYear(d.getUTCFullYear() + k);
			if (d.getUTCMonth() !== month) {
				d.setUTCDate(0); // Feb 29 → Feb 28
			}
			return d;
		}
		default:
			return d;
	}
}

/** What clocks in `zone` show at `at`, written as a UTC date. */
const clockIn = (at: Date, zone: string): Date =>
	new Date(at.getTime() + zoneOffsetMinutes(zone, at.getTime()) * MINUTE_MS);

/**
 * The instant clocks in `zone` show `clock` (see `clockIn`). A time that is
 * skipped when clocks go forward becomes the one an hour later.
 */
function instantOf(clock: Date, zone: string): Date {
	const wall = clock.getTime();
	const before = (ms: number) => wall - zoneOffsetMinutes(zone, ms) * MINUTE_MS;
	const guess = before(wall);
	const at = before(guess);
	return new Date(
		clockIn(new Date(at), zone).getTime() === wall ? at : Math.max(at, guess)
	);
}

/**
 * Start/end of every child occurrence of a series (the root itself excluded).
 * Legacy iterated from "now" with PHP strtotime quirks; we iterate from the
 * root's start, keep the duration, stop at the end of the `repeatEnd` day and
 * cap at MAX_OCCURRENCES. The dates are counted on the clock of the series' time
 * zone, so 20:00 stays 20:00 when clocks change and a monthly date keeps its day
 * (#4508). A series from before has no zone and counts in UTC; there a whole day
 * counts its months from its noon: from its midnight, 1 March in Singapore is
 * still February in UTC.
 */
export function generateOccurrences(
	root: { startAt: Date; endAt?: Date | null; timeZone?: string | null },
	interval: EventRepeatInterval,
	repeatEnd: Date | null | undefined,
	max = MAX_OCCURRENCES
): { startAt: Date; endAt: Date | null }[] {
	if (interval === "none" || !repeatEnd) {
		return [];
	}
	const duration = root.endAt
		? root.endAt.getTime() - root.startAt.getTime()
		: null;
	const limit = Math.min(
		repeatEnd.getTime(),
		root.startAt.getTime() + MAX_REPEAT_SPAN_MS
	);
	const { timeZone } = root;
	const utcBase = isAllDay(root) ? wholeDayNoon(root.startAt) : root.startAt;
	const shift = utcBase.getTime() - root.startAt.getTime();
	const base = timeZone ? clockIn(root.startAt, timeZone) : utcBase;
	const out: { startAt: Date; endAt: Date | null }[] = [];
	for (let k = 1; out.length < max; k += 1) {
		const date = addInterval(base, interval, k);
		const startAt = timeZone
			? instantOf(date, timeZone)
			: new Date(date.getTime() - shift);
		if (startAt.getTime() > limit) {
			break;
		}
		out.push({
			endAt: duration === null ? null : new Date(startAt.getTime() + duration),
			startAt,
		});
	}
	return out;
}

/** UTC day slot "YYYY-MM-DD". */
export const daySlot = (d: Date): string => d.toISOString().slice(0, 10);

/** Start of the UTC day containing `d`. */
export const startOfUtcDay = (d: Date): Date =>
	new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** Singapore, the community's home: UTC+8 all year. */
const SGT_OFFSET_MS = 8 * HOUR_MS;

/** The Singapore day containing `d`: its date and its first and last moments. */
export function singaporeDay(d: Date): {
	end: Date;
	slot: string;
	start: Date;
} {
	const local = startOfUtcDay(new Date(d.getTime() + SGT_OFFSET_MS));
	const start = new Date(local.getTime() - SGT_OFFSET_MS);
	return {
		end: new Date(start.getTime() + DAY_MS),
		slot: daySlot(local),
		start,
	};
}
