import { describe, expect, test } from "bun:test";

import {
	cleanBadgeYear,
	LEGACY_BADGE_TITAN1,
	LEGACY_BADGE_TITAN2,
	legacyBadgeOf,
	legacyBadgeYear,
	TITAN2_FIRST_YEAR,
} from "./flair-legacy";

describe("legacy medals", () => {
	test("no join date earns the Titan 1 medal, without a year", () => {
		expect(legacyBadgeOf(null)).toEqual({
			id: LEGACY_BADGE_TITAN1,
			year: null,
		});
	});

	test("a dated join earns the Titan 2 Legacy medal of that UTC year", () => {
		expect(legacyBadgeOf(new Date("2018-06-13T04:00:00Z"))).toEqual({
			id: LEGACY_BADGE_TITAN2,
			year: 2018,
		});
		expect(legacyBadgeOf(new Date("2026-02-01T00:00:00Z")).year).toBe(2026);
		// The year is read in UTC, the same way the medal art reads it.
		expect(legacyBadgeYear(new Date("2020-12-31T23:59:59Z"))).toBe(2020);
		expect(legacyBadgeYear(new Date("2021-01-01T00:00:00Z"))).toBe(2021);
	});

	test("cleanBadgeYear keeps whole years from the first dated join", () => {
		expect(cleanBadgeYear(TITAN2_FIRST_YEAR)).toBe(2018);
		expect(cleanBadgeYear(2026)).toBe(2026);
		for (const raw of [
			2017,
			2020.5,
			"2020",
			10_000,
			null,
			undefined,
			Number.NaN,
		]) {
			expect(cleanBadgeYear(raw)).toBeUndefined();
		}
	});
});
