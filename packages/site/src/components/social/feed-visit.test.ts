import { expect, test } from "bun:test";

import {
	AWAY_MS,
	goesOn,
	newVisit,
	placeLeft,
	READS_MIN,
	type Visit,
	withRead,
} from "./feed-visit";

const NOW = Date.UTC(2027, 0, 10, 12);
const at = (minute: number) => new Date(NOW - minute * 60_000).toISOString();
const SAVED = new Date(NOW).toISOString();
const reading = (visit: Visit, ...minutes: number[]) =>
	minutes.reduce((next, minute) => withRead(next, at(minute), NOW), visit);

test("a visit ends after half an hour away, or with another reader", () => {
	const visit = newVisit("ana", null, NOW);
	expect(goesOn(visit, "ana", NOW + AWAY_MS - 1)).toBe(true);
	expect(goesOn(visit, "ana", NOW + AWAY_MS)).toBe(false);
	expect(goesOn(visit, "", NOW)).toBe(false);
	expect(goesOn(undefined, "", NOW)).toBe(false);
});

test("a look at the top moves no place", () => {
	expect(READS_MIN).toBe(3);
	const visit = newVisit("ana", null, NOW);
	expect(placeLeft(visit, SAVED)).toBeNull();
	expect(placeLeft(reading(visit, 1, 2, 2, 1), SAVED)).toBeNull();
});

test("the place is the lowest post that was read, up is not back", () => {
	const visit = reading(newVisit("ana", null, NOW), 1, 2, 9, 3, 2);
	expect(placeLeft(visit, SAVED)).toEqual({
		savedAt: SAVED,
		seen: at(1),
		stop: at(9),
	});
});

test("the newest seen never goes back", () => {
	const base = { savedAt: at(100), seen: at(20), stop: at(50) };
	// Jumped to the old place and read on from there.
	const visit = reading(newVisit("ana", base, NOW), 50, 51, 52);
	expect(placeLeft(visit, SAVED)).toEqual({
		savedAt: SAVED,
		seen: at(20),
		stop: at(52),
	});
	expect(visit.base).toBe(base);
});
