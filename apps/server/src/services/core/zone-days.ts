// Whole days on the viewer's clock (#1476): the charts that count live rows
// per day (staff home, a staff member's page, the ledgers) group them by the
// zone the site asks for in `?timezone=`, UTC without one. A day is written as
// the UTC midnight of its date ("2026-12-03" is Dec 3, 00:00 UTC in ms), so
// steps of DAY_MS stay right when clocks change; `dayStart` turns it into the
// instant it begins in the zone. Totals stored per UTC day never go through
// here: they keep their date.
import { z } from "zod";

import { isKnownZone, zoneOffsetMinutes } from "../game/core/zone";

const MINUTE = 60_000;
export const DAY_MS = 86_400_000;

/** `?timezone=Asia/Singapore` of a chart; `chartZone` reads it. */
export const timezoneQuery = z.string().max(64).optional();

/**
 * The zone a chart groups by, under the name the database knows too; UTC
 * when it is missing or not a zone, so a chart never fails over it.
 */
export function chartZone(timezone?: string): string {
	if (!isKnownZone(timezone)) {
		return "UTC";
	}
	return new Intl.DateTimeFormat("en-US", {
		timeZone: timezone,
	}).resolvedOptions().timeZone;
}

/** The day clocks in `zone` show at `ms`. */
export function dayIn(ms: number, zone: string): number {
	const wall = ms + zoneOffsetMinutes(zone, ms) * MINUTE;
	return Math.floor(wall / DAY_MS) * DAY_MS;
}

/** The instant (epoch ms) `day` begins in `zone`. */
export function dayStart(day: number, zone: string): number {
	const guess = day - zoneOffsetMinutes(zone, day) * MINUTE;
	const at = day - zoneOffsetMinutes(zone, guess) * MINUTE;
	// Where clocks jump at midnight the day begins at 01:00, not at 23:00.
	return dayIn(at, zone) < day ? guess : at;
}

/** "YYYY-MM-DD" of a day. */
export const dayKey = (day: number): string =>
	new Date(day).toISOString().slice(0, 10);

/** `dayKey` of a date field in an aggregation. */
export const dayOf = (field: string, zone: string) => ({
	$dateToString: { date: field, format: "%Y-%m-%d", timezone: zone },
});
