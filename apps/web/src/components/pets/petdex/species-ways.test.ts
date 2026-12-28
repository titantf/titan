/// <reference types="bun" />
// How to get each species (#3608): the eggs of the pools, the shop's egg and
// breeding, with chances that add up over an egg.
import { expect, test } from "bun:test";
import { PET_EGG_KEYS, petEggName } from "@hype/contracts/pets/eggs";
import { EGG_SPECIES } from "@hype/contracts/pets/species";

import { speciesWays } from "./species-ways";

const EVERY_WAY = EGG_SPECIES.map(speciesWays);

test("every species comes from the shop's egg, a found one and breeding", () => {
	for (const ways of EVERY_WAY) {
		const labels = ways.map(({ label }) => label);
		expect(labels).toContain("Pet Egg");
		expect(labels).toContain("Pet breeding");
		expect(labels.length).toBeGreaterThanOrEqual(3);
		expect(new Set(labels).size).toBe(labels.length);
	}
});

test("the chances of one egg add up to 100%", () => {
	for (const egg of ["Pet Egg", ...PET_EGG_KEYS.map(petEggName)]) {
		const sum = EVERY_WAY.flat()
			.filter(({ label }) => label === egg)
			.reduce((total, { chance }) => total + (chance ?? 0), 0);
		expect(sum).toBeCloseTo(100, 6);
	}
});
