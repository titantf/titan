// Pure date helpers for events: all-day / live rules, recurrence generation and
// range overlap. No DB access (unit-tested in schedule.test.ts).
import type { EventRepeatInterval } from "@hype/db";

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

/**
 * Start/end of every child occurrence of a series (the root itself excluded).
 * Legacy iterated from "now" with PHP strtotime quirks; we iterate from the
 * root's start, keep the duration, stop at the end of the `repeatEnd` day and
 * cap at MAX_OCCURRENCES.
 */
export function generateOccurrences(
	root: { startAt: Date; endAt?: Date | null },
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
	const out: { startAt: Date; endAt: Date | null }[] = [];
	for (let k = 1; out.length < max; k += 1) {
		const startAt = addInterval(root.startAt, interval, k);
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
