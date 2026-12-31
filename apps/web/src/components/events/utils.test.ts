/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { EventItem } from "./types";
import {
	addDays,
	countdown,
	dateTile,
	eventAt,
	formatDate,
	formatEventRange,
	formatLongDay,
	formatShortDay,
	isOver,
	joinLine,
	listedOn,
	onDay,
	onEveryServer,
	quarterRange,
	rangeFor,
	shownStart,
	startOfDay,
	weekStrip,
	whenLines,
} from "./utils";

/** Midnight at the start of a December day, on the clock of this machine. */
const midnight = (day: number) => new Date(2026, 11, day);
const event = (start: Date, end: Date | null, allDay = false) =>
	({
		allDay,
		endAt: end?.toISOString() ?? null,
		startAt: start.toISOString(),
	}) as EventItem;
const daysOf = (e: EventItem) =>
	[24, 25, 26, 27, 28, 29].filter((day) => onDay(e, midnight(day)));

describe("onDay", () => {
	test("an event that ends at midnight is not on the day that starts then", () => {
		expect(daysOf(event(midnight(25), midnight(28)))).toEqual([25, 26, 27]);
	});

	test("an event that ends after midnight is on that day too", () => {
		expect(daysOf(event(midnight(25), new Date(2026, 11, 28, 1)))).toEqual([
			25, 26, 27, 28,
		]);
	});

	test("an event with no end is on the day it starts, also at midnight", () => {
		expect(daysOf(event(midnight(26), null))).toEqual([26]);
		expect(daysOf(event(midnight(26), null, true))).toEqual([26]);
	});
});

describe("listedOn", () => {
	const week = [24, 25, 26, 27, 28, 29];
	const listed = (e: EventItem) =>
		week.filter((day) => listedOn(e, midnight(day), midnight(24)));

	test("an event that runs on is named on its first day only", () => {
		expect(listed(event(midnight(25), midnight(28)))).toEqual([25]);
	});

	test("an event from before the week is named on the week's first day", () => {
		expect(listed(event(midnight(1), new Date(2027, 1, 28)))).toEqual([24]);
	});

	test("an event that is over is named nowhere", () => {
		expect(listed(event(midnight(1), midnight(20)))).toEqual([]);
	});
});

describe("isOver", () => {
	const at = (day: number, hour = 0) => new Date(2026, 11, day, hour).getTime();

	test("an event that runs or is still to come is not over", () => {
		const e = event(midnight(25), midnight(28));
		expect(isOver(e, at(24))).toBe(false);
		expect(isOver(e, at(27))).toBe(false);
		expect(isOver(e, at(28, 1))).toBe(true);
	});

	test("an all-day event is over after its day, one with no end once it started", () => {
		const allDay = event(midnight(25), null, true);
		expect(isOver(allDay, at(25, 12))).toBe(false);
		expect(isOver(allDay, at(26))).toBe(true);
		const open = event(midnight(25), null);
		expect(isOver(open, at(24, 23))).toBe(false);
		expect(isOver(open, at(25, 1))).toBe(true);
	});
});

describe("whole days", () => {
	const now = midnight(26).getTime();

	test("the last day shown is the last day of the event", () => {
		const e = event(midnight(25), midnight(28));
		expect(formatEventRange(e)).toBe(
			`${formatDate(midnight(25))} → ${formatDate(midnight(27))}`
		);
		expect(whenLines(e, now).day).toBe(
			`${formatShortDay(midnight(25))} to ${formatShortDay(midnight(27))}`
		);
	});

	test("one whole day is said once", () => {
		const e = event(midnight(25), midnight(26));
		expect(formatEventRange(e)).toBe(formatDate(midnight(25)));
		expect(whenLines(e, now)).toEqual({
			day: formatLongDay(midnight(25)),
			hours: "All day",
		});
	});
});

// Its maker picked a date, not a moment (#4255).
describe("an all-day event made in another zone", () => {
	/** 1 January at midnight in Singapore and in New York. */
	const singapore = event(new Date("2026-12-31T16:00:00.000Z"), null, true);
	const newYork = event(new Date("2027-01-01T05:00:00.000Z"), null, true);
	const zones = ["America/Los_Angeles", "UTC", "Asia/Tokyo"];

	test("starts on that date for every viewer", () => {
		for (const e of [singapore, newYork]) {
			expect(zones.map((zone) => shownStart(e, zone).toISOString())).toEqual([
				"2027-01-01T08:00:00.000Z",
				"2027-01-01T00:00:00.000Z",
				"2026-12-31T15:00:00.000Z",
			]);
		}
	});

	test("is listed under that date and no other", () => {
		for (const e of [singapore, newYork]) {
			for (const zone of zones) {
				const from = startOfDay(new Date("2026-12-30T12:00:00.000Z"), zone);
				const days = weekStrip(from, zone).filter((_, i) =>
					listedOn(e, addDays(from, i, zone), from, zone)
				);
				expect(days).toEqual([{ day: 1, weekday: "Fri" }]);
			}
		}
	});

	test("says that date on its page, its tile and in the table", () => {
		const now = new Date(2027, 0, 1).getTime();
		for (const e of [singapore, newYork]) {
			expect(whenLines(e, now)).toEqual({
				day: "Friday 1 January",
				hours: "All day",
			});
			expect(formatEventRange(e)).toBe("1 Jan 2027");
			expect(dateTile(shownStart(e))).toEqual({ day: "1", month: "Jan" });
		}
	});

	test("an event with hours keeps its moment", () => {
		const timed = event(new Date("2026-12-31T16:00:00.000Z"), null);
		expect(shownStart(timed, "Asia/Tokyo").toISOString()).toBe(timed.startAt);
	});
});

describe("the year of a day", () => {
	const inYear = (year: number) => new Date(year, 6, 1).getTime();
	const party = event(new Date(2026, 11, 31, 22), new Date(2027, 0, 1, 2));

	test("a day of another year has its year", () => {
		const day = formatLongDay(midnight(31));
		expect(whenLines(party, inYear(2026)).day).toBe(day);
		expect(whenLines(party, inYear(2027)).day).toBe(`${day} 2026`);
	});

	test("so has the end of an event that runs over New Year", () => {
		const end = formatShortDay(new Date(2027, 0, 1));
		expect(whenLines(party, inYear(2026)).hours).toContain(` to ${end} 2027, `);
		expect(whenLines(party, inYear(2027)).hours).toContain(` to ${end}, `);
	});

	test("and both ends of whole days", () => {
		const e = event(midnight(30), new Date(2027, 0, 3));
		const [from, to] = [midnight(30), new Date(2027, 0, 2)].map(formatShortDay);
		expect(whenLines(e, inYear(2027)).day).toBe(`${from} 2026 to ${to}`);
	});
});

// A page left open keeps the answer of the server (#2843 was the seasons).
describe("an event on a page left open", () => {
	const HOUR = 3_600_000;
	const start = midnight(31).getTime();
	const e = {
		...event(midnight(31), new Date(start + 2 * HOUR)),
		live: false,
	};

	test("it is live from its start to its end", () => {
		expect(eventAt(e, start - 1)).toBe(e);
		expect(eventAt(e, start).live).toBe(true);
		const running: typeof e = { ...e, live: true };
		expect(eventAt(running, start + 3 * HOUR).live).toBe(false);
	});

	test("an all-day event is live on its day, one with no end never", () => {
		const allDay = { ...e, allDay: true, endAt: e.startAt };
		expect(eventAt(allDay, start + 23 * HOUR).live).toBe(true);
		expect(eventAt(allDay, start + 24 * HOUR).live).toBe(false);
		expect(eventAt({ ...e, endAt: null }, start).live).toBe(false);
	});

	test("its countdown is the one of the moment it is asked for", () => {
		expect(countdown(e, start - 2.2 * HOUR)).toBe("Starts in 2 hours");
		expect(countdown(e, start - 0.7 * HOUR)).toBe("Starts in 42 minutes");
		expect(countdown(e, start + 0.8 * HOUR)).toBe("Ends in 1 hour");
		expect(countdown(e, start + 4.2 * HOUR)).toBe("Ended 2 hours ago");
	});
});

describe("an event without sign-up", () => {
	const start = midnight(25).getTime();
	const e = event(midnight(25), midnight(26));

	test("before the start it says to join when it starts", () => {
		expect(joinLine(e, start - 1)).toBe(
			"No sign-up needed. Join when it starts."
		);
	});

	test("from the first moment on it says to join now", () => {
		expect(joinLine(e, start)).toBe("No sign-up needed. Join now.");
		expect(joinLine(e, start + 3_600_000)).toBe("No sign-up needed. Join now.");
	});

	test("an all-day event says to join now on its day", () => {
		const allDay = event(midnight(25), null, true);
		expect(joinLine(allDay, start + 3_600_000)).toBe(
			"No sign-up needed. Join now."
		);
	});
});

describe("onEveryServer", () => {
	const own = {
		canRegister: false,
		host: null,
		link: "",
		live: true,
		serverIp: "",
	};

	test("titan.tf's own live event without a server or link", () => {
		expect(onEveryServer(own)).toBe(true);
	});

	test("not before or after it, and not with a place or sign-up", () => {
		expect(onEveryServer({ ...own, live: false })).toBe(false);
		expect(onEveryServer({ ...own, canRegister: true })).toBe(false);
		expect(onEveryServer({ ...own, link: "https://discord.gg/x" })).toBe(false);
		expect(onEveryServer({ ...own, serverIp: "10.0.0.1:27015" })).toBe(false);
	});

	test("not a player's event: only its host knows where it is", () => {
		const host = { avatar: "", name: "Scout", nameColor: "", steamId: "1" };
		expect(onEveryServer({ ...own, host: { ...host, userId: "1" } })).toBe(
			false
		);
	});
});

describe("weekStrip", () => {
	const text = (days: ReturnType<typeof weekStrip>) =>
		days.map((d) => `${d.weekday} ${d.day}`);
	const week = [
		"Sat 26",
		"Sun 27",
		"Mon 28",
		"Tue 29",
		"Wed 30",
		"Thu 31",
		"Fri 1",
	];

	test("the first render shows the server's UTC days in every time zone", () => {
		const early = new Date("2026-12-26T00:00:00.000Z");
		const late = new Date("2026-12-26T23:59:59.000Z");
		expect(text(weekStrip(early, "UTC"))).toEqual(week);
		expect(text(weekStrip(late, "UTC"))).toEqual(week);
	});

	test("after that it shows the viewer's own days", () => {
		expect(text(weekStrip(midnight(26)))).toEqual(week);
		expect(text(weekStrip(new Date(2026, 11, 26, 23, 59)))).toEqual(week);
	});
});

describe("quarterRange", () => {
	const december = new Date(2026, 11, 26, 16);

	test("a quarter that is over is the one of next year", () => {
		expect(quarterRange("Q1", december)).toEqual({
			from: new Date(2027, 0, 1),
			to: new Date(2027, 2, 31, 23, 59, 59),
		});
		expect(quarterRange("Q3", december).from).toEqual(new Date(2027, 6, 1));
	});

	test("the running quarter and the ones to come are this year's", () => {
		expect(quarterRange("Q4", december).from).toEqual(new Date(2026, 9, 1));
		const newYear = new Date(2027, 0, 1);
		expect(quarterRange("Q1", newYear).from).toEqual(newYear);
		expect(quarterRange("Q4", newYear).from).toEqual(new Date(2027, 9, 1));
	});
});

// Upcoming asks again each day, so a tab left open goes on to the next one.
describe("rangeFor", () => {
	const before = new Date("2026-12-31T23:59:00.000Z");
	const after = new Date("2027-01-01T00:01:00.000Z");

	test("the week starts on the new day after midnight", () => {
		expect(rangeFor("week", before, "UTC").from).toEqual(
			new Date("2026-12-31T00:00:00.000Z")
		);
		expect(rangeFor("week", after, "UTC")).toEqual({
			from: new Date("2027-01-01T00:00:00.000Z"),
			to: new Date("2027-01-07T23:59:59.999Z"),
		});
	});

	test("Q4 is the one of the new year once that has begun", () => {
		expect(rangeFor("Q4", before, "UTC").from).toEqual(
			new Date("2026-10-01T00:00:00.000Z")
		);
		expect(rangeFor("Q4", after, "UTC").from).toEqual(
			new Date("2027-10-01T00:00:00.000Z")
		);
	});
});

// The zone picked in Settings, whatever the zone of this machine (#4506).
describe("the days of a picked zone", () => {
	const NEW_YORK = "America/New_York";
	const SINGAPORE = "Asia/Singapore";
	/** 11:00 on 31 December in New York, midnight on 1 January in Singapore. */
	const turn = new Date("2026-12-31T16:00:00.000Z");
	const iso = (d: Date) => d.toISOString();

	test("a day starts at midnight there, also across New Year", () => {
		expect(iso(startOfDay(turn, NEW_YORK))).toBe("2026-12-31T05:00:00.000Z");
		expect(iso(addDays(turn, 1, NEW_YORK))).toBe("2027-01-01T05:00:00.000Z");
		expect(iso(startOfDay(turn, SINGAPORE))).toBe("2026-12-31T16:00:00.000Z");
		expect(iso(addDays(turn, -1, SINGAPORE))).toBe("2026-12-30T16:00:00.000Z");
	});

	test("a day is as long as the clocks make it", () => {
		const change = startOfDay(new Date("2026-03-08T12:00:00.000Z"), NEW_YORK);
		expect(iso(change)).toBe("2026-03-08T05:00:00.000Z");
		expect(iso(addDays(change, 1, NEW_YORK))).toBe("2026-03-09T04:00:00.000Z");
		// No midnight on this day in Santiago: 23:59 is followed by 01:00.
		const skipped = new Date("2026-09-06T12:00:00.000Z");
		expect(iso(startOfDay(skipped, "America/Santiago"))).toBe(
			"2026-09-06T04:00:00.000Z"
		);
	});

	test("an event is listed on the day it starts there", () => {
		const e = event(turn, null);
		const listed = (zone: string) => {
			const from = startOfDay(new Date("2026-12-30T12:00:00.000Z"), zone);
			return weekStrip(from, zone)
				.filter((_, i) => listedOn(e, addDays(from, i, zone), from, zone))
				.map((d) => `${d.weekday} ${d.day}`);
		};
		expect(listed(NEW_YORK)).toEqual(["Thu 31"]);
		expect(listed(SINGAPORE)).toEqual(["Fri 1"]);
	});

	test("a quarter starts and ends at midnight there", () => {
		expect(quarterRange("Q4", turn, NEW_YORK)).toEqual({
			from: new Date("2026-10-01T04:00:00.000Z"),
			to: new Date("2027-01-01T04:59:59.000Z"),
		});
		// It is 2027 in Singapore already: Q4 is the one at the end of that year.
		expect(quarterRange("Q4", turn, SINGAPORE)).toEqual({
			from: new Date("2027-09-30T16:00:00.000Z"),
			to: new Date("2027-12-31T15:59:59.000Z"),
		});
		expect(quarterRange("Q1", turn, SINGAPORE).from).toEqual(turn);
	});
});
