// Themed chests hold no weapons (#4586): the Weapondex says so, and so do the
// opening and the odds page, which ask the same rule (./chest.ts).
import { describe, expect, test } from "bun:test";
import {
	RANDOM_WEAPON_CHESTS,
	RANDOM_WEAPON_DEFAULTS,
	type RandomWeaponSettings,
} from "@hype/contracts/random-weapons";

import { SEASONAL_CHESTS } from "../catalog";
import { rollsRarity, TIME_CAPSULE_FUNCTION } from "../time-capsule";
import { chestWeaponOdds, chestWeapons, poolShare } from "./chest";

/** Every chest that is not a plain one: the seasonal ones and the capsule. */
const THEMED = [...Object.keys(SEASONAL_CHESTS), TIME_CAPSULE_FUNCTION];

/** Staff can set the chance of a weapon as high as they like. */
const ALWAYS: RandomWeaponSettings = {
	...RANDOM_WEAPON_DEFAULTS,
	chests: { ...RANDOM_WEAPON_DEFAULTS.chests, chancePct: 100 },
};

describe("themed chests", () => {
	test("a plain chest of every rarity can give a weapon", () => {
		for (const quality of RANDOM_WEAPON_CHESTS) {
			const chest = { function: "Chest", quality };
			expect(chestWeapons(chest, ALWAYS)?.chancePct).toBe(100);
		}
	});

	// The capsule rolls its rarity as a plain chest does, but has no weapons.
	test("the Time Capsule rolls a rarity", () => {
		expect(rollsRarity(TIME_CAPSULE_FUNCTION)).toBe(true);
	});

	for (const name of THEMED) {
		test(`${name} never gives a weapon`, () => {
			for (const quality of [...RANDOM_WEAPON_CHESTS, null]) {
				const chest = { function: name, quality };
				for (const settings of [RANDOM_WEAPON_DEFAULTS, ALWAYS]) {
					expect(chestWeapons(chest, settings)).toBeNull();
					expect(chestWeaponOdds(chest, settings)).toBeNull();
					expect(poolShare(chest, settings)).toBe(1);
				}
			}
		});
	}
});
