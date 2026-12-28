/** The species of the Petdex (#3608): their pages, numbers and dates. */
import { describe, expect, test } from "bun:test";

import { petAddedOn, petIsNew, petSpeciesBySlug } from "./dex";
import { petDexNumber, petPagePath, petSlug } from "./picture";
import { EGG_SPECIES } from "./species";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The tabs of the Petdex: no species may take their address. */
const TABS = ["breeding", "leaderboards"];

describe("the Petdex", () => {
	test("every species has its own page, and none is a tab", () => {
		for (const species of EGG_SPECIES) {
			expect(petSpeciesBySlug(petSlug(species.name))).toBe(species);
			expect(TABS).not.toContain(petSlug(species.name));
		}
		expect(petSpeciesBySlug("no-such-pet")).toBeNull();
		expect(petPagePath({ name: "Cosmetic Case (Official)" })).toBe(
			"/pets/cosmetic-case-official"
		);
	});

	test("a number has three digits", () => {
		expect(petDexNumber(1)).toBe("#001");
		expect(petDexNumber(161)).toBe("#161");
	});

	// A failure here: add a line to PET_BATCHES in ./dex.ts.
	test("every species has the day it was added", () => {
		expect(
			EGG_SPECIES.filter(({ id }) => !DAY.test(petAddedOn(id) ?? "")).map(
				({ name }) => name
			)
		).toEqual([]);
	});

	test("the newest species are new, and one without a day is", () => {
		const newest = EGG_SPECIES.map(({ id }) => petAddedOn(id) ?? "")
			.toSorted()
			.at(-1);
		for (const { id } of EGG_SPECIES) {
			expect(petIsNew(id)).toBe(petAddedOn(id) === newest);
		}
		expect(petAddedOn(9999)).toBeNull();
		expect(petIsNew(9999)).toBe(true);
	});
});
