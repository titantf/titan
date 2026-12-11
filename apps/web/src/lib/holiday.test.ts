/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	HOLIDAY_OVERRIDE_KEY,
	holidayActive,
	parseHolidayOverride,
	parseHolidayValue,
	readHolidayOverride,
	resolveHoliday,
} from "./holiday";

const utc = (y: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0) =>
	new Date(Date.UTC(y, m - 1, d, h, min, s, ms));

function memoryStore(initial: Record<string, string> = {}) {
	const data = new Map(Object.entries(initial));
	return {
		data,
		getItem: (k: string) => data.get(k) ?? null,
		removeItem: (k: string) => {
			data.delete(k);
		},
		setItem: (k: string, v: string) => {
			data.set(k, v);
		},
	};
}

describe("holidayActive", () => {
	test("on from 1 December 00:00 UTC", () => {
		expect(holidayActive(utc(2026, 12, 1))).toBe(true);
		expect(holidayActive(utc(2026, 11, 30, 23, 59, 59, 999))).toBe(false);
	});

	test("on through Christmas and New Year", () => {
		expect(holidayActive(utc(2026, 12, 25, 12))).toBe(true);
		expect(holidayActive(utc(2026, 12, 31, 23, 59))).toBe(true);
		expect(holidayActive(utc(2027, 1, 1))).toBe(true);
	});

	test("on to the end of 6 January UTC, off on the 7th", () => {
		expect(holidayActive(utc(2027, 1, 6, 23, 59, 59, 999))).toBe(true);
		expect(holidayActive(utc(2027, 1, 7))).toBe(false);
	});

	test("off the rest of the year", () => {
		expect(holidayActive(utc(2026, 11, 29))).toBe(false);
		expect(holidayActive(utc(2027, 2, 1))).toBe(false);
		expect(holidayActive(utc(2027, 7, 4))).toBe(false);
	});

	test("uses UTC, not local time", () => {
		// 30 Nov 20:00 in New York is already 1 Dec 01:00 UTC
		expect(holidayActive(new Date("2026-11-30T20:00:00-05:00"))).toBe(true);
		// 1 Dec 07:00 in Singapore is still 30 Nov 23:00 UTC
		expect(holidayActive(new Date("2026-12-01T07:00:00+08:00"))).toBe(false);
	});

	test("an invalid date is off", () => {
		expect(holidayActive(new Date(Number.NaN))).toBe(false);
	});
});

describe("parseHolidayOverride", () => {
	test("on and off values", () => {
		expect(parseHolidayOverride("?holiday=1")).toBe(true);
		expect(parseHolidayOverride("?holiday=0")).toBe(false);
		expect(parseHolidayOverride("holiday=on")).toBe(true);
		expect(parseHolidayOverride("?x=2&holiday=OFF")).toBe(false);
		expect(parseHolidayOverride(new URLSearchParams("holiday=true"))).toBe(
			true
		);
	});

	test("missing or unknown is no override", () => {
		expect(parseHolidayOverride("")).toBeNull();
		expect(parseHolidayOverride(null)).toBeNull();
		expect(parseHolidayOverride(undefined)).toBeNull();
		expect(parseHolidayOverride("?other=1")).toBeNull();
		expect(parseHolidayOverride("?holiday=maybe")).toBeNull();
		expect(parseHolidayOverride("?holiday=")).toBeNull();
	});

	test("parseHolidayValue trims and ignores case", () => {
		expect(parseHolidayValue(" Yes ")).toBe(true);
		expect(parseHolidayValue("No")).toBe(false);
		expect(parseHolidayValue(null)).toBeNull();
	});
});

describe("readHolidayOverride", () => {
	test("the URL wins and is remembered for the visit", () => {
		const store = memoryStore();
		expect(readHolidayOverride("?holiday=1", store)).toBe(true);
		expect(store.data.get(HOLIDAY_OVERRIDE_KEY)).toBe("1");
		// A later page without the parameter keeps it
		expect(readHolidayOverride("", store)).toBe(true);
		expect(readHolidayOverride("?holiday=0", store)).toBe(false);
		expect(readHolidayOverride("?page=2", store)).toBe(false);
	});

	test("an unknown value clears the stored override", () => {
		const store = memoryStore({ [HOLIDAY_OVERRIDE_KEY]: "1" });
		expect(readHolidayOverride("?holiday=auto", store)).toBeNull();
		expect(store.data.has(HOLIDAY_OVERRIDE_KEY)).toBe(false);
		expect(readHolidayOverride("", store)).toBeNull();
	});

	test("works without storage, and survives storage that throws", () => {
		expect(readHolidayOverride("?holiday=1")).toBe(true);
		expect(readHolidayOverride("")).toBeNull();
		const broken = {
			getItem: () => {
				throw new Error("blocked");
			},
			removeItem: () => {
				throw new Error("blocked");
			},
			setItem: () => {
				throw new Error("blocked");
			},
		};
		expect(readHolidayOverride("?holiday=0", broken)).toBe(false);
		expect(readHolidayOverride("", broken)).toBeNull();
	});
});

describe("resolveHoliday", () => {
	test("the override beats the date", () => {
		expect(resolveHoliday(utc(2026, 11, 29), true)).toBe(true);
		expect(resolveHoliday(utc(2026, 12, 25), false)).toBe(false);
	});

	test("no override follows the date", () => {
		expect(resolveHoliday(utc(2026, 11, 29), null)).toBe(false);
		expect(resolveHoliday(utc(2026, 12, 25), null)).toBe(true);
	});
});
