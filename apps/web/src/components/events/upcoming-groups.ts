import type { EventItem } from "./types";
import {
	addDays,
	listedOn,
	type RangeId,
	shownStart,
	startOfDay,
} from "./utils";

export interface EventGroup {
	day: Date;
	events: EventItem[];
	key: string;
}

/**
 * The days of Upcoming. A week: 7 of them, each event on one. A quarter: one
 * per day that something starts; what runs already is on the first day the
 * list covers, which is today or the start of the quarter, never a past day.
 */
export function groupEvents(
	id: RangeId,
	from: Date,
	events: EventItem[],
	zone: string,
	today: number
): EventGroup[] {
	if (id === "week") {
		return Array.from({ length: 7 }, (_, i) => {
			const day = addDays(from, i, zone);
			return {
				day,
				events: events.filter((e) => listedOn(e, day, from, zone)),
				key: day.toISOString(),
			};
		});
	}
	const first = Math.max(from.getTime(), today);
	const byDay = new Map<string, EventGroup>();
	for (const e of events) {
		const start = startOfDay(shownStart(e, zone), zone).getTime();
		const day = new Date(Math.max(start, first));
		const key = day.toISOString();
		const group = byDay.get(key) ?? { day, events: [], key };
		group.events.push(e);
		byDay.set(key, group);
	}
	return [...byDay.values()].sort((a, b) => a.day.getTime() - b.day.getTime());
}
