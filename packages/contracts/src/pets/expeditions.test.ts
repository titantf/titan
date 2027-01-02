// The rules of pet expeditions (#3612): the chance, the pay and the maps.
//
// Run: bun test packages/contracts/src/pets/expeditions.test.ts
import { describe, expect, test } from "bun:test";

import {
	dailyPlaces,
	EXPEDITION_DAILY_PLACES,
	EXPEDITION_HOURS,
	EXPEDITION_LEVELS,
	EXPEDITION_MAX_CHANCE,
	EXPEDITION_MIN_CHANCE,
	EXPEDITION_MOOD_BONUS,
	EXPEDITION_PLACE_KEYS,
	EXPEDITION_PLACES,
	expeditionChance,
	expeditionFood,
	expeditionPay,
	expeditionPetAdds,
	expeditionPlace,
	expeditionPlayMax,
	findChancePct,
	findOneIn,
	openPlaces,
	placeMap,
	suitedPets,
} from "./expeditions";

const HARVEST = expeditionPlace("koth_harvest_final");

describe("the chance of a trip", () => {
	test("is 60% for a team as strong as the map asks for", () => {
		expect(expeditionChance(HARVEST, [{ mood: "brave", power: 200 }])).toBe(60);
	});

	test("grows with the strength and with each pet that suits the map", () => {
		const team = [
			{ mood: "playful", power: 100 },
			{ mood: "shy", power: 100 },
		] as const;
		expect(expeditionChance(HARVEST, team)).toBe(
			60 + 2 * EXPEDITION_MOOD_BONUS
		);
		expect(suitedPets(HARVEST, ["playful", "brave"])).toBe(1);
	});

	test("is the sum of what each pet adds", () => {
		const team = [
			{ mood: "playful", power: 100 },
			{ mood: "brave", power: 54 },
		] as const;
		const tenths = team.map((pet) => expeditionPetAdds(HARVEST, pet));
		expect(tenths).toEqual([350, 162]);
		// 51.2%
		expect(expeditionChance(HARVEST, team)).toBe(51);
	});

	test("stays between 20% and 95%", () => {
		expect(expeditionChance(HARVEST, [{ mood: "brave", power: 1 }])).toBe(
			EXPEDITION_MIN_CHANCE
		);
		expect(expeditionChance(HARVEST, [{ mood: "shy", power: 9999 }])).toBe(
			EXPEDITION_MAX_CHANCE
		);
	});
});

describe("what a trip gives", () => {
	test("more for longer trips, more pets and harder maps", () => {
		expect(expeditionPay("easy", { hours: 1, pets: 1, success: true })).toEqual(
			{ credits: 15, xp: 10 }
		);
		expect(
			expeditionPay("hard", { hours: 12, pets: 3, success: true })
		).toEqual({ credits: 1440, xp: 120 });
	});

	test("less after a failure, never nothing", () => {
		for (const level of EXPEDITION_LEVELS) {
			for (const hours of EXPEDITION_HOURS) {
				const good = expeditionPay(level, { hours, pets: 1, success: true });
				const bad = expeditionPay(level, { hours, pets: 1, success: false });
				expect(bad.credits).toBeGreaterThan(0);
				expect(bad.credits).toBeLessThan(good.credits);
				expect(bad.xp).toBeLessThan(good.xp);
			}
		}
	});

	test("a full pet has the food for the longest trip", () => {
		expect(expeditionFood(12)).toBe(60);
	});

	test("the chance of a find adds up over the hours", () => {
		expect(findChancePct(40, 1)).toBeCloseTo(2.5);
		expect(findChancePct(40, 2)).toBeCloseTo(4.9375);
	});
});

test("three maps for each level, each listed once", () => {
	expect(
		[...EXPEDITION_PLACES, ...EXPEDITION_DAILY_PLACES.flat()].map(
			({ key }) => key
		)
	).toEqual([...EXPEDITION_PLACE_KEYS]);
	for (const level of EXPEDITION_LEVELS) {
		expect(
			EXPEDITION_PLACES.filter((place) => place.level === level)
		).toHaveLength(3);
	}
});

describe("the maps of the day (#6995)", () => {
	const MONDAY = new Date("2026-12-28T00:00:00Z");

	test("are one of each level, and change at 00:00 UTC", () => {
		for (const places of EXPEDITION_DAILY_PLACES) {
			expect(places.map(({ level }) => level)).toEqual([...EXPEDITION_LEVELS]);
		}
		const today = dailyPlaces(MONDAY);
		expect(dailyPlaces(new Date("2026-12-28T23:59:59Z"))).toBe(today);
		expect(dailyPlaces(new Date("2026-12-29T00:00:00Z"))).not.toBe(today);
		expect(openPlaces(MONDAY)).toHaveLength(3 + EXPEDITION_PLACES.length);
	});

	test("have twice the chance of a find", () => {
		const [place] = dailyPlaces(MONDAY);
		expect(place && findOneIn(40, place)).toBe(20);
		expect(findOneIn(40, HARVEST)).toBe(40);
	});

	test("go by the file of the map for their picture", () => {
		expect(placeMap(expeditionPlace("bowl_alley"))).toBe("bowl_alley_rc1");
		expect(placeMap(HARVEST)).toBe("koth_harvest_final");
	});
});

test("play takes off half of a trip at most (#6995)", () => {
	expect(EXPEDITION_HOURS.map(expeditionPlayMax)).toEqual([30, 120, 240, 360]);
});
