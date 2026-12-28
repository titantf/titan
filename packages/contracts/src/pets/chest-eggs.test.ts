/** Pet Eggs in chests (#3609): the chances add up, and better chests give better eggs. */
import { describe, expect, test } from "bun:test";

import { RANDOM_WEAPON_CHESTS } from "../random-weapons";
import {
	CHEST_EGG_ONE_IN,
	CHEST_EGG_PCT,
	CHEST_EGG_WEIGHTS,
} from "./chest-eggs";

describe("chest eggs", () => {
	test.each([...RANDOM_WEAPON_CHESTS])(
		"the weights of a %s chest add up",
		(chest) => {
			const weights = Object.values(CHEST_EGG_WEIGHTS[chest]);
			expect(weights.reduce((sum, weight) => sum + weight, 0)).toBe(1000);
			expect(Math.min(...weights)).toBeGreaterThan(0);
		}
	);

	test("a better chest gives better eggs", () => {
		const great = RANDOM_WEAPON_CHESTS.map((chest) => {
			const { epic, legendary, mythic } = CHEST_EGG_WEIGHTS[chest];
			return epic + legendary + mythic;
		});
		expect(great).toEqual(great.toSorted((a, b) => a - b));
		expect(new Set(great).size).toBe(great.length);
	});

	test("one chest in 200 has one", () => {
		expect(CHEST_EGG_ONE_IN).toBe(200);
		expect(CHEST_EGG_PCT).toBe(0.5);
	});
});
