import { afterEach, describe, expect, setSystemTime, test } from "bun:test";

import { GALLERY_FIRST_YEAR, galleryYears } from "./gallery-submissions";
import { gallerySubmitFormSchema } from "./gallery-submissions-schemas";

afterEach(() => {
	setSystemTime();
});

/** What the server says to a post of `year` at `now`. */
const takes = (year: number, now: string) => {
	setSystemTime(new Date(now));
	return gallerySubmitFormSchema.shape.year.safeParse(String(year)).success;
};

describe("the years of a gallery picture", () => {
	test("newest first, back to the year TF2 came out", () => {
		const years = galleryYears(new Date("2026-06-01T00:00:00Z"));
		expect(years[0]).toBe(2026);
		expect(years.at(-1)).toBe(GALLERY_FIRST_YEAR);
	});

	test("the new year starts with the first place on Earth to reach it", () => {
		const before = "2026-12-31T09:59:59Z";
		const singapore = "2026-12-31T16:00:00Z";
		expect(galleryYears(new Date(before))[0]).toBe(2026);
		expect(takes(2027, before)).toBe(false);
		expect(galleryYears(new Date(singapore))[0]).toBe(2027);
		expect(takes(2027, singapore)).toBe(true);
		expect(takes(2028, singapore)).toBe(false);
	});
});
