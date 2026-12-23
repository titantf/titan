/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	isTimeZone,
	offsetLabel,
	pickedZone,
	zonedFormat,
	zoneLabel,
	zoneName,
	zoneOffset,
	zoneOffsetName,
} from "@/lib/zone";

const WINTER = "2026-12-20T00:00:00.000Z";
const SUMMER = "2026-07-01T00:00:00.000Z";

describe("isTimeZone", () => {
	test("knows IANA zones, refuses empty and made-up ones", () => {
		expect(isTimeZone("Asia/Singapore")).toBe(true);
		expect(isTimeZone("UTC")).toBe(true);
		expect(isTimeZone("")).toBe(false);
		expect(isTimeZone("Mars/Olympus")).toBe(false);
		expect(isTimeZone(null)).toBe(false);
	});
});

describe("pickedZone", () => {
	test("only a zone picked by hand; Auto follows the browser", () => {
		const timezone = "Asia/Singapore";
		expect(pickedZone({ timezone, timezoneAuto: false })).toBe(timezone);
		expect(pickedZone({ timezone, timezoneAuto: true })).toBeNull();
		expect(pickedZone({ timezone })).toBeNull();
		expect(pickedZone(null)).toBeNull();
	});
});

describe("zoneLabel", () => {
	test("the short name players know, else the offset", () => {
		expect(zoneLabel(WINTER, "Asia/Singapore")).toBe("SGT");
		expect(zoneLabel(WINTER, "America/New_York")).toBe("EST");
		expect(zoneLabel(SUMMER, "America/New_York")).toBe("EDT");
		expect(zoneLabel(WINTER, "Asia/Kolkata")).toBe("IST");
		expect(zoneLabel(WINTER, "UTC")).toBe("UTC");
		expect(zoneLabel(WINTER, "Asia/Kathmandu")).toBe("UTC+5:45");
	});

	test("empty for no date or no zone", () => {
		expect(zoneLabel(null, "Asia/Singapore")).toBe("");
		expect(zoneLabel("not a date", "Asia/Singapore")).toBe("");
		expect(zoneLabel(WINTER, "Mars/Olympus")).toBe("");
	});
});

describe("offsets", () => {
	test("minutes ahead of UTC and their label", () => {
		expect(zoneOffset(Date.parse(WINTER), "Asia/Singapore")).toBe(480);
		expect(zoneOffset(Date.parse(WINTER), "America/New_York")).toBe(-300);
		expect(offsetLabel(0)).toBe("UTC");
		expect(offsetLabel(330)).toBe("UTC+5:30");
		expect(offsetLabel(-210)).toBe("UTC-3:30");
	});

	test("picker labels", () => {
		expect(zoneOffsetName("Asia/Singapore", Date.parse(WINTER))).toBe(
			"Asia/Singapore (UTC+8)"
		);
		expect(zoneName("America/New_York", WINTER)).toBe("America/New York (EST)");
	});
});

describe("zonedFormat", () => {
	test("a zone named in the options wins", () => {
		const utc = zonedFormat("en-US", {
			hour: "numeric",
			hourCycle: "h23",
			timeZone: "UTC",
		});
		expect(utc.format(new Date(WINTER))).toBe("00");
		const sg = zonedFormat("en-US", {
			hour: "numeric",
			hourCycle: "h23",
			timeZone: "Asia/Singapore",
		});
		expect(sg.format(new Date(WINTER))).toBe("08");
		expect(
			sg.formatToParts(new Date(WINTER)).find((p) => p.type === "hour")?.value
		).toBe("08");
	});
});
