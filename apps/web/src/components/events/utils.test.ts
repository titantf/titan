/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { EventItem } from "./types";
import {
	addDays,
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
	test("the last day shown is the last day of the event", () => {
		const e = event(midnight(25), midnight(28));
		expect(formatEventRange(e)).toBe(
			`${formatDate(midnight(25))} → ${formatDate(midnight(27))}`
		);
		expect(whenLines(e).day).toBe(
			`${formatShortDay(midnight(25))} to ${formatShortDay(midnight(27))}`
		);
	});

	test("one whole day is said once", () => {
		const e = event(midnight(25), midnight(26));
		expect(formatEventRange(e)).toBe(formatDate(midnight(25)));
		expect(whenLines(e)).toEqual({
			day: formatLongDay(midnight(25)),
			hours: "All day",
		});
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
