/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { christmasAt } from "./christmas-season";
import { holidayTuneAt, holidayTuneWait } from "./holiday-music";

const at = (iso: string) => Date.parse(iso);
const HOUR = 3_600_000;

describe("the music of the holidays (#7070)", () => {
	// Two years in a row: nobody has to do anything for the second one.
	for (const year of [2026, 2027]) {
		test(`${year}: the medley starts on 1 December`, () => {
			expect(holidayTuneAt(at(`${year}-11-30T23:59:59.999Z`))).toBeNull();
			expect(holidayTuneAt(at(`${year}-12-01T00:00:00.000Z`))).toBe(
				"christmas"
			);
		});

		test(`${year}: the song takes over on 31 December`, () => {
			expect(holidayTuneAt(at(`${year}-12-30T23:59:59.999Z`))).toBe(
				"christmas"
			);
			expect(holidayTuneAt(at(`${year}-12-31T00:00:00.000Z`))).toBe("new-year");
		});

		test(`${year}: the song plays on after Christmas, until 8 January`, () => {
			const next = year + 1;
			expect(holidayTuneAt(at(`${next}-01-01T00:00:00.000Z`))).toBe("new-year");
			const after = at(`${next}-01-02T16:00:00.000Z`);
			expect(christmasAt(after)).toBe(false);
			expect(holidayTuneAt(after)).toBe("new-year");
			expect(holidayTuneAt(at(`${next}-01-07T23:59:59.999Z`))).toBe("new-year");
			expect(holidayTuneAt(at(`${next}-01-08T00:00:00.000Z`))).toBeNull();
		});
	}

	test("an open tab waits for exactly the next change, all year round", () => {
		const turns: string[] = [];
		let now = at("2026-11-01T00:00:00Z");
		while (now < at("2028-06-01T00:00:00Z")) {
			const before = holidayTuneAt(now);
			now += holidayTuneWait(now);
			expect(holidayTuneAt(now)).not.toBe(before);
			expect(holidayTuneAt(now - 1)).toBe(before);
			turns.push(`${new Date(now).toISOString()} ${holidayTuneAt(now)}`);
		}
		expect(turns.slice(0, 6)).toEqual([
			"2026-12-01T00:00:00.000Z christmas",
			"2026-12-31T00:00:00.000Z new-year",
			"2027-01-08T00:00:00.000Z null",
			"2027-12-01T00:00:00.000Z christmas",
			"2027-12-31T00:00:00.000Z new-year",
			"2028-01-08T00:00:00.000Z null",
		]);
	});

	test("the wait crosses New Year", () => {
		expect(holidayTuneWait(at("2026-12-31T00:00:00Z"))).toBe(8 * 24 * HOUR);
		expect(holidayTuneWait(at("2027-01-07T23:00:00Z"))).toBe(HOUR);
	});
});
