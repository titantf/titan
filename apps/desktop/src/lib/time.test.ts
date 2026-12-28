import { describe, expect, test } from "bun:test";

import {
	formatClock,
	formatDate,
	formatDateTime,
	instantMs,
	isZone,
	offsetLabel,
	pickZone,
	relativeTime,
	systemZone,
	timeAgo,
	timeLeft,
	zoneLabel,
	zoneOffset,
} from "./time";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const now = Date.parse("2026-12-19T09:21:00Z");
const after = (ms: number) => new Date(now + ms).toISOString();

const WINTER = Date.parse("2026-01-15T12:00:00Z");
const SUMMER = Date.parse("2026-07-15T12:00:00Z");
const SINGAPORE_LABEL = /^(SGT|UTC\+8)$/u;
const TOKYO_LABEL = /^([A-Z]{2,5}|UTC\+9)$/u;
// 20:00 UTC on 19 Dec: already the 20th in Singapore. ICU may put a narrow
// space before AM/PM.
const LATE = "2026-12-19T20:00:00Z";
const LATE_SINGAPORE = /^Dec 20, 2026, 4:00\sAM (SGT|UTC\+8)$/u;
const LATE_NEW_YORK = /^Dec 19, 2026, 3:00\sPM EST$/u;
const CLOCK_SINGAPORE = /^08:00 (SGT|UTC\+8)$/u;

describe("instants", () => {
	test("ISO text, epoch ms and a Date are the same instant", () => {
		const iso = "2026-12-19T09:21:00Z";
		expect(instantMs(iso)).toBe(now);
		expect(instantMs(now)).toBe(now);
		expect(instantMs(new Date(now))).toBe(now);
		expect(instantMs("not a date")).toBeNaN();
	});
});

describe("the player's zone", () => {
	test("the account's zone when this webview knows it", () => {
		expect(isZone("Asia/Singapore")).toBe(true);
		expect(isZone("Mars/Olympus_Mons")).toBe(false);
		expect(pickZone("Asia/Singapore")).toBe("Asia/Singapore");
		expect(pickZone(" America/New_York ")).toBe("America/New_York");
	});

	test("this computer's zone when signed out, unset or unknown", () => {
		const own = systemZone();
		expect(own.length).toBeGreaterThan(0);
		expect(pickZone(undefined)).toBe(own);
		expect(pickZone(null)).toBe(own);
		expect(pickZone("")).toBe(own);
		expect(pickZone("Mars/Olympus_Mons")).toBe(own);
	});
});

describe("zone labels", () => {
	test("offsets in minutes, daylight saving included", () => {
		expect(zoneOffset(WINTER, "Asia/Singapore")).toBe(480);
		expect(zoneOffset(WINTER, "America/New_York")).toBe(-300);
		expect(zoneOffset(SUMMER, "America/New_York")).toBe(-240);
		expect(zoneOffset(WINTER, "Asia/Kolkata")).toBe(330);
		expect(zoneOffset(WINTER, "UTC")).toBe(0);
	});

	test("the offset when a zone has no short name", () => {
		expect(offsetLabel(480)).toBe("UTC+8");
		expect(offsetLabel(330)).toBe("UTC+5:30");
		expect(offsetLabel(-210)).toBe("UTC-3:30");
		expect(offsetLabel(-300)).toBe("UTC-5");
		expect(offsetLabel(0)).toBe("UTC");
	});

	test("the short name players know, else the offset", () => {
		expect(zoneLabel(WINTER, "America/New_York")).toBe("EST");
		expect(zoneLabel(SUMMER, "America/New_York")).toBe("EDT");
		expect(zoneLabel(WINTER, "UTC")).toBe("UTC");
		expect(zoneLabel(WINTER, "Asia/Singapore")).toMatch(SINGAPORE_LABEL);
		expect(zoneLabel(WINTER, "Asia/Tokyo")).toMatch(TOKYO_LABEL);
		expect(zoneLabel("not a date", "UTC")).toBe("");
	});
});

describe("dates and times in the player's zone", () => {
	test("the same instant falls on the player's own day", () => {
		expect(formatDate(LATE, "Asia/Singapore")).toBe("20 Dec 2026");
		expect(formatDate(LATE, "America/New_York")).toBe("19 Dec 2026");
		expect(formatDate("", "UTC")).toBe("");
	});

	test("a full date and time carries the zone", () => {
		expect(formatDateTime(LATE, "Asia/Singapore")).toMatch(LATE_SINGAPORE);
		expect(formatDateTime(LATE, "America/New_York")).toMatch(LATE_NEW_YORK);
		expect(formatDateTime("not a date", "UTC")).toBe("");
	});

	test("a clock time reads like resets 08:00 SGT", () => {
		const midnight = "2026-12-20T00:00:00Z";
		expect(formatClock(midnight, "Asia/Singapore")).toMatch(CLOCK_SINGAPORE);
		expect(formatClock(midnight, "America/New_York")).toBe("19:00 EST");
		expect(formatClock(midnight, "UTC")).toBe("00:00 UTC");
	});
});

describe("relative times", () => {
	test("the website's long wording", () => {
		expect(relativeTime(after(-3 * MIN), now)).toBe("3 minutes ago");
		expect(relativeTime(after(2 * HOUR), now)).toBe("in 2 hours");
		expect(relativeTime(after(-DAY), now)).toBe("1 day ago");
		expect(relativeTime(after(35 * HOUR), now)).toBe("in 1 day");
		expect(relativeTime(after(0), now)).toBe("now");
		expect(relativeTime("not a date", now)).toBe("");
	});

	test("the short wording of lists; numbers are Unix seconds", () => {
		expect(timeAgo(after(-20_000), now)).toBe("just now");
		expect(timeAgo(after(-5 * MIN), now)).toBe("5m ago");
		expect(timeAgo((now - 3 * DAY) / 1000, now)).toBe("3d ago");
		expect(timeAgo(after(-2 * HOUR), now)).toBe("2h ago");
		expect(timeAgo("not a date", now)).toBe("just now");
	});
});

describe("timeLeft", () => {
	test("days and hours, hours and minutes, then minutes (as the site)", () => {
		expect(timeLeft(after(86 * HOUR + 5 * MIN), now)).toBe("3 d 14 h");
		expect(timeLeft(after(48 * HOUR), now)).toBe("2 d");
		expect(timeLeft(after(14 * HOUR + 39 * MIN), now)).toBe("14 h 39 min");
		expect(timeLeft(after(2 * HOUR), now)).toBe("2 h");
		expect(timeLeft(after(12 * MIN + 30_000), now)).toBe("13 min");
		expect(timeLeft(after(10_000), now)).toBe("1 min");
	});

	test("null when passed or unknown", () => {
		expect(timeLeft(after(-MIN), now)).toBeNull();
		expect(timeLeft(after(0), now)).toBeNull();
		expect(timeLeft(null, now)).toBeNull();
		expect(timeLeft("not a date", now)).toBeNull();
	});
});
