import { describe, expect, test } from "bun:test";

import {
	BIRTHDAY_FLAIR,
	BIRTHDAY_HAT_YEARS,
	birthdayHatFor,
	birthdayHatId,
	birthdayHatYearsNeeded,
	flairListed,
} from "./flair-birthday";
import { findFlairItem, flairPriceCents } from "./flair-catalog";

const YEAR_SUFFIX_RE = / \(\d+\)$/u;

describe("birthday hats", () => {
	test("one hat a year, every year from 2026 with no gaps", () => {
		expect(BIRTHDAY_HAT_YEARS[0]).toBe(2026);
		BIRTHDAY_HAT_YEARS.forEach((year, i) => {
			expect(year).toBe(2026 + i);
		});
	});

	test("each year looks different: its own name and its own blurb", () => {
		const names = BIRTHDAY_FLAIR.map((i) => i.name.replace(YEAR_SUFFIX_RE, ""));
		expect(new Set(names).size).toBe(names.length);
		expect(new Set(BIRTHDAY_FLAIR.map((i) => i.blurb)).size).toBe(
			BIRTHDAY_FLAIR.length
		);
	});

	test("hats are in the catalogue, never sold, and named with their year", () => {
		for (const year of BIRTHDAY_HAT_YEARS) {
			const item = findFlairItem(birthdayHatId(year));
			expect(item?.kind).toBe("hat");
			expect(item?.birthday).toBe(year);
			expect(item?.name).toContain(String(year));
			expect(item?.season).toBeUndefined();
			expect(item ? flairPriceCents(item) : -1).toBeNull();
		}
	});

	test("birthdayHatFor picks that year's hat, or none", () => {
		expect(birthdayHatFor(2026)).toBe("hat-birthday-2026");
		expect(birthdayHatFor(2030)).toBe("hat-birthday-2030");
		expect(birthdayHatFor(2025)).toBeNull();
		expect(birthdayHatFor(2099)).toBeNull();
	});

	test("next year's hat stays hidden until its year starts (UTC+14 first)", () => {
		const hat2027 = { birthday: 2027 };
		expect(flairListed(hat2027, Date.UTC(2026, 11, 30))).toBe(false);
		// Still 2026 everywhere at 31 Dec 09:59 UTC; 10:00 is 1 Jan in UTC+14.
		expect(flairListed(hat2027, Date.UTC(2026, 11, 31, 9, 59))).toBe(false);
		expect(flairListed(hat2027, Date.UTC(2026, 11, 31, 10))).toBe(true);
		expect(flairListed({ birthday: 2026 }, Date.UTC(2026, 11, 1))).toBe(true);
		expect(flairListed({}, 0)).toBe(true);
	});

	test("from 1 December next year needs its hat too", () => {
		expect(birthdayHatYearsNeeded(Date.UTC(2026, 10, 30, 23, 59))).toEqual([
			2026,
		]);
		expect(birthdayHatYearsNeeded(Date.UTC(2026, 11, 1))).toEqual([2026, 2027]);
		expect(birthdayHatYearsNeeded(Date.UTC(2030, 11, 31, 23))).toEqual([
			2030, 2031,
		]);
		expect(birthdayHatYearsNeeded(Date.UTC(2031, 0, 1))).toEqual([2031]);
	});

	// Real clock on purpose: this goes red on 1 December of a year whose next
	// year has no hat yet, a month before anyone would miss one. Fix it by
	// adding that year's hat (./flair-birthday.ts, its drawing and colours).
	test("a hat for this year and, from 1 December, next year", () => {
		const missing = birthdayHatYearsNeeded(Date.now()).filter(
			(year) => birthdayHatFor(year) === null
		);
		expect(missing).toEqual([]);
	});
});
