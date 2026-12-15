/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	apiDownTitle,
	BACK_SOON,
	backLine,
	cleanUntil,
	cleanWhat,
	DEFAULT_WHAT,
	detailLine,
	FOLLOW_LINKS,
	IMPORT_DETAIL,
	localTimePart,
	NOTHING_SET,
	retryAfterSeconds,
	sgtTime,
	statusFromHeaders,
	statusHeaders,
	UNPLANNED_TITLE,
	UNTIL_HEADER,
	upcomingTime,
	WHAT_HEADER,
} from "./api-down-copy";

const NOW = Date.parse("2026-12-09T02:00:00Z"); // 10:00 SGT
const DIGIT = /\d/;

describe("headline", () => {
	test("a planned stop says what is happening", () => {
		expect(apiDownTitle({ until: null, what: "importing data" })).toBe(
			"titan.tf is importing data."
		);
		expect(apiDownTitle({ until: null, what: "moving servers" })).toBe(
			"titan.tf is moving servers."
		);
	});

	test("nothing set (an unplanned outage) never claims an import", () => {
		expect(apiDownTitle(NOTHING_SET)).toBe(UNPLANNED_TITLE);
		expect(UNPLANNED_TITLE).toBe("titan.tf is updating.");
	});
});

describe("what an import is", () => {
	test("importing data: one honest line, no numbers or progress", () => {
		expect(detailLine({ until: null, what: DEFAULT_WHAT })).toBe(IMPORT_DETAIL);
		expect(IMPORT_DETAIL).toBe(
			"We're bringing everything over from the old titan.tf site. The site stays closed until the import is done."
		);
		expect(IMPORT_DETAIL).not.toMatch(DIGIT);
	});

	test("an unplanned outage or another phrase claims no import", () => {
		expect(detailLine(NOTHING_SET)).toBeNull();
		expect(detailLine({ until: null, what: "moving servers" })).toBeNull();
	});
});

describe("where to follow along", () => {
	test("the real Discord invite and Steam group, nothing else", () => {
		expect(FOLLOW_LINKS).toEqual([
			{ href: "https://discord.gg/VxPwYfXduh", label: "Discord" },
			{
				href: "https://steamcommunity.com/groups/titantf",
				label: "Steam group",
			},
		]);
	});
});

describe("second line", () => {
	test("a time ahead is shown in SGT", () => {
		expect(backLine("2026-12-09T16:30:00+08:00", NOW)).toBe(
			"Back about 16:30 SGT."
		);
		expect(backLine("2026-12-09T03:05:00Z", NOW)).toBe("Back about 11:05 SGT.");
		expect(sgtTime("2026-12-09T16:30:00+08:00", NOW)).toBe("16:30 SGT");
	});

	test("no, an invalid, an offset-less or a passed time: Back soon.", () => {
		for (const until of [
			null,
			undefined,
			"",
			"soon",
			"2026-12-09T16:30:00",
			"2026-13-45T99:00:00Z",
			"2026-12-09T01:00:00Z",
			"2026-12-09T02:00:00Z",
		]) {
			expect(backLine(until, NOW)).toBe(BACK_SOON);
			expect(sgtTime(until, NOW)).toBeNull();
		}
		expect(BACK_SOON).toBe("Back soon.");
	});
});

describe("the visitor's own time", () => {
	const at = new Date("2026-12-09T16:30:00+08:00");

	test("added for a zone whose clock differs from SGT", () => {
		expect(localTimePart(at, "UTC")).toBe("8:30 AM your time");
		expect(localTimePart(at, "America/New_York")).toBe("3:30 AM your time");
		expect(localTimePart(at, "Europe/Berlin")).toBe("9:30 AM your time");
	});

	test("left out when the zone reads the same as SGT", () => {
		expect(localTimePart(at, "Asia/Singapore")).toBeNull();
		expect(localTimePart(at, "Asia/Kuala_Lumpur")).toBeNull();
		expect(localTimePart(at, "Asia/Manila")).toBeNull();
	});

	test("upcomingTime only for a valid time ahead", () => {
		expect(upcomingTime("2026-12-09T16:30:00+08:00", NOW)?.toISOString()).toBe(
			"2026-12-09T08:30:00.000Z"
		);
		expect(upcomingTime("2026-12-09T01:00:00Z", NOW)).toBeNull();
	});
});

describe("Retry-After", () => {
	test("seconds until the time", () => {
		expect(retryAfterSeconds("2026-12-09T02:10:00Z", NOW)).toBe(600);
		expect(retryAfterSeconds("2026-12-09T02:00:00.5Z", NOW)).toBe(30);
	});

	test("at least 30 s, at most 1 h", () => {
		expect(retryAfterSeconds("2026-12-09T02:00:05Z", NOW)).toBe(30);
		expect(retryAfterSeconds("2026-12-09T09:00:00Z", NOW)).toBe(3600);
	});

	test("120 s with no, an invalid or a passed time", () => {
		for (const until of [null, "", "soon", "2026-12-09T01:00:00Z"]) {
			expect(retryAfterSeconds(until, NOW)).toBe(120);
		}
	});
});

describe("the phrase and the time from a status file", () => {
	test("what: plain text, one line, no trailing period, at most 40", () => {
		expect(cleanWhat("importing data")).toBe("importing data");
		expect(cleanWhat("  moving\n servers. ")).toBe("moving servers");
		expect(cleanWhat("<b>x</b>")).toBe("<b>x</b>"); // escaped where shown
		expect(cleanWhat("x".repeat(40))).toBe("x".repeat(40));
		expect(cleanWhat("x".repeat(41))).toBeNull();
		expect(cleanWhat("")).toBeNull();
		expect(cleanWhat(" . ")).toBeNull();
		expect(cleanWhat(42)).toBeNull();
	});

	test("until: an ISO time that names its offset", () => {
		expect(cleanUntil(" 2026-12-09T16:30:00+08:00 ")).toBe(
			"2026-12-09T16:30:00+08:00"
		);
		expect(cleanUntil("2026-12-09T08:30Z")).toBe("2026-12-09T08:30Z");
		expect(cleanUntil("2026-12-09T16:30:00")).toBeNull();
		expect(cleanUntil("16:30")).toBeNull();
		expect(cleanUntil(1_765_000_000_000)).toBeNull();
	});
});

describe("/readyz headers", () => {
	test("round trip, the phrase URI-encoded", () => {
		const status = {
			until: "2026-12-09T16:30:00+08:00",
			what: "importing données",
		};
		const headers = new Headers(statusHeaders(status));
		expect(headers.get(WHAT_HEADER)).toBe("importing%20donn%C3%A9es");
		expect(headers.get(UNTIL_HEADER)).toBe(status.until);
		expect(statusFromHeaders(headers)).toEqual(status);
	});

	test("nothing set sends nothing", () => {
		expect(statusHeaders(NOTHING_SET)).toEqual({});
		expect(statusFromHeaders(new Headers())).toEqual(NOTHING_SET);
	});

	test("a bad header is ignored", () => {
		expect(
			statusFromHeaders(
				new Headers({ [WHAT_HEADER]: "%E0%A4%A", [UNTIL_HEADER]: "x" })
			)
		).toEqual(NOTHING_SET);
	});
});
