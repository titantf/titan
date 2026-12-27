// The turn of the year has an ISO week 53 (28 December 2026 to 3 January
// 2027). Every week key, daily slot and weekly slot is walked hour by hour over
// it: no week or day is skipped, repeated or split at New Year.
import { describe, expect, test } from "bun:test";
import { weekNumber, weekStart } from "@hype/contracts/guilds-week";
import { utcDay, utcWeek } from "@hype/contracts/utc-day";
import { Cron } from "croner";

import { SERVER_TEST_DB_URL } from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;

const { weekStamp } = await import(
	"../services/game/players-chat/weekly-claim"
);
const { weekStart: closeWeek } = await import("../services/market/close-stats");
const { weekStartKey } = await import("../services/titles/periods");
const { scheduleSlot } = await import("./catch-up");

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const FROM = Date.parse("2026-12-20T00:00:00Z");
const UNTIL = Date.parse("2027-01-12T00:00:00Z");

const HOURS = Array.from(
	{ length: (UNTIL - FROM) / HOUR_MS },
	(_, i) => new Date(FROM + i * HOUR_MS)
);

const MONDAYS = ["2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04"];
const LAST_MONDAY = "2027-01-11";

/** Each value once, in the order it comes: a repeat shows as a second entry. */
const turns = <T>(of: (at: Date) => T): T[] => {
	const seen: T[] = [];
	for (const at of HOURS) {
		const value = of(at);
		if (seen.at(-1) !== value) {
			seen.push(value);
		}
	}
	return seen;
};

const slots = (schedule: string): string[] => {
	const cron = new Cron(schedule, { paused: true, timezone: "UTC" });
	try {
		return turns((at) => scheduleSlot(cron, at)?.toISOString() ?? "none");
	} finally {
		cron.stop();
	}
};

describe("the turn of the year", () => {
	test("every kind of week key changes on Monday only", () => {
		const weeks = [...MONDAYS, LAST_MONDAY];
		expect(turns(utcWeek)).toEqual(weeks);
		expect(turns(weekStartKey)).toEqual(weeks);
		expect(turns((at) => utcDay(new Date(weekStart(at.getTime()))))).toEqual(
			weeks
		);
		expect(turns((at) => utcDay(closeWeek(at)))).toEqual(weeks);
		expect(turns((at) => utcDay(new Date(weekStamp(at) * DAY_MS)))).toEqual(
			weeks
		);
	});

	test("the weeks are numbered 51, 52, 53, 1 and 2", () => {
		expect(turns((at) => weekNumber(at.getTime()))).toEqual([51, 52, 53, 1, 2]);
	});

	test("the Monday job has one slot in each week", () => {
		expect(slots("0 0 * * 1")).toEqual(
			[...MONDAYS, LAST_MONDAY].map((day) => `${day}T00:00:00.000Z`)
		);
	});

	test("a daily job has one slot on each day", () => {
		expect(slots("0 0 * * *")).toEqual(
			turns(utcDay).map((day) => `${day}T00:00:00.000Z`)
		);
		expect(turns(utcDay)).toHaveLength((UNTIL - FROM) / DAY_MS);
	});
});
