/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	parseSeasonOverride,
	resolveSeason,
	SEASONS,
	seasonAt,
} from "./seasonal-theme";

const utc = (iso: string) => new Date(`${iso}Z`);

describe("seasonAt: christmas runs 1 Dec 00:00 UTC to 16 Jan 00:00 UTC", () => {
	test("30 Nov 23:59 UTC is off", () => {
		expect(seasonAt(utc("2026-11-30T23:59:59.999"))).toBeNull();
		expect(seasonAt(utc("2026-11-30T23:59:00"))).toBeNull();
	});

	test("1 Dec 00:00 UTC is on", () => {
		expect(seasonAt(utc("2026-12-01T00:00:00"))).toBe("christmas");
	});

	test("the middle of December is on", () => {
		expect(seasonAt(utc("2026-12-25T12:00:00"))).toBe("christmas");
	});

	test("31 Dec 23:59 UTC is on", () => {
		expect(seasonAt(utc("2026-12-31T23:59:00"))).toBe("christmas");
		expect(seasonAt(utc("2026-12-31T23:59:59.999"))).toBe("christmas");
	});

	test("New Year and the first half of January are on", () => {
		expect(seasonAt(utc("2027-01-01T00:00:00"))).toBe("christmas");
		expect(seasonAt(utc("2027-01-15T23:59:59.999"))).toBe("christmas");
	});

	test("16 Jan 00:00 UTC is off", () => {
		expect(seasonAt(utc("2027-01-16T00:00:00"))).toBeNull();
	});

	test("the rest of the year is off", () => {
		for (const iso of [
			"2026-01-16T00:00:00",
			"2026-06-01T00:00:00",
			"2026-10-31T23:00:00",
		]) {
			expect(seasonAt(utc(iso))).toBeNull();
		}
	});

	test("goes by UTC, not the local clock", () => {
		// 1 Dec 07:59 in Singapore is still 30 Nov in UTC.
		expect(seasonAt(new Date("2026-12-01T07:59:00+08:00"))).toBeNull();
		expect(seasonAt(new Date("2026-12-01T08:00:00+08:00"))).toBe("christmas");
		// 15 Jan 19:00 in New York is already 16 Jan in UTC.
		expect(seasonAt(new Date("2027-01-15T19:00:00-05:00"))).toBeNull();
	});

	test("every year, not only 2026", () => {
		expect(seasonAt(utc("2030-12-01T00:00:00"))).toBe("christmas");
		expect(seasonAt(utc("2031-01-16T00:00:00"))).toBeNull();
	});

	test("one window, in one place", () => {
		expect(SEASONS.christmas.start).toEqual([11, 1]);
		expect(SEASONS.christmas.end).toEqual([0, 16]);
	});
});

describe("the ?season= preview", () => {
	const november = utc("2026-11-29T10:00:00");
	const december = utc("2026-12-10T10:00:00");

	test("?season=christmas turns it on outside December", () => {
		expect(resolveSeason(november, "christmas")).toBe("christmas");
		expect(resolveSeason(utc("2026-11-30T23:59:00"), "christmas")).toBe(
			"christmas"
		);
	});

	test("?season=off turns it off in December", () => {
		expect(resolveSeason(december, "off")).toBeNull();
		expect(resolveSeason(utc("2026-12-01T00:00:00"), "off")).toBeNull();
	});

	test("auto, unknown or missing values follow the date", () => {
		for (const value of ["auto", "summer", "", null, undefined]) {
			expect(resolveSeason(november, value)).toBeNull();
			expect(resolveSeason(december, value)).toBe("christmas");
		}
	});

	test("case and spaces do not matter", () => {
		expect(parseSeasonOverride(" Christmas ")).toBe("christmas");
		expect(parseSeasonOverride("OFF")).toBe("off");
		expect(parseSeasonOverride("halloween")).toBeNull();
	});
});
