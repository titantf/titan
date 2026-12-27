import { describe, expect, test } from "bun:test";

import {
	isPetType,
	PET_ITEM_TYPE,
	PET_ITEM_TYPES,
	PET_SLOT_ID,
	PET_SLOT_KEY,
	PETS_PUBLIC,
	petsShownTo,
} from "./pets";
import {
	isPetFoodKey,
	isPetFull,
	PET_FOOD_KEYS,
	PET_FOODS,
	PET_FULL_MINUTES,
	petFoodAfter,
	petFoodAfterMeal,
	petFoodFunction,
	petFoodOf,
	petHunger,
	shownPetFood,
} from "./pets/care";
import { petSkin } from "./pets/genes";
import { checkPetName } from "./pets/names";
import { PET_SPECIES, petSkins, petSpecies } from "./pets/species";

describe("types and slot", () => {
	test("only the exact type is a pet", () => {
		expect(PET_ITEM_TYPES.filter(isPetType)).toEqual([PET_ITEM_TYPE]);
		expect(isPetType(" Pet ")).toBe(true);
		expect(isPetType("pet")).toBe(false);
		expect(isPetType("Petal")).toBe(false);
		expect(isPetType(null)).toBe(false);
	});

	test("the slot's number and key are what the plugin was built on", () => {
		expect([PET_SLOT_ID, PET_SLOT_KEY]).toEqual([84, "pet"]);
	});

	test("staff see pets before players do", () => {
		expect(petsShownTo(true)).toBe(true);
		expect(petsShownTo(false)).toBe(PETS_PUBLIC);
	});
});

describe("species", () => {
	test("numbers run from 1 without a gap", () => {
		const ids = [...PET_SPECIES.keys()];
		expect(ids).toEqual(ids.map((_, at) => at + 1));
		expect(ids.length).toBeGreaterThan(150);
	});

	test("each has a name, a normal skin its model has and a known food", () => {
		for (const { favourite, id, name, skin, skins } of PET_SPECIES.values()) {
			expect([id, name === ""]).toEqual([id, false]);
			expect([id, skin >= 0 && skin < skins]).toEqual([id, true]);
			expect([id, isPetFoodKey(favourite)]).toEqual([id, true]);
		}
	});

	test("an unknown number is no species", () => {
		expect(petSpecies(0)).toBeNull();
		expect(petSpecies(1_000_000)).toBeNull();
	});

	test("the normal skin is the first of all", () => {
		const species = petSpecies(1);
		if (!species) {
			throw new Error("species 1 is missing");
		}
		expect(petSkins({ ...species, skin: 2, skins: 4 })).toEqual([2, 0, 1, 3]);
	});

	test("an owned pet keeps its place, whatever number the skin has (#2672)", () => {
		const spy = petSpecies(54);
		const book = petSpecies(91);
		if (!(spy && book)) {
			throw new Error("species 54 or 91 is missing");
		}
		const inSkin = (place: number) => ({
			skin: { hidden: [0, 0] as [number, number], shown: place },
		});
		expect(petSkins(spy)).toEqual([0, 1, 2, 3, 22, 23, 24, 25]);
		expect(petSkin(inSkin(4), spy)).toBe(22);
		expect(petSkin(inSkin(7), spy)).toBe(25);
		// The second skin it never had: such a pet looks as it always did.
		expect(petSkins(book)).toEqual([0]);
		expect(petSkin(inSkin(1), book)).toBe(0);
	});
});

describe("hunger", () => {
	test("fed above 50, hungry from 1 to 50, starving at 0", () => {
		expect([100, 51, 50, 1, 0].map(petHunger)).toEqual([
			"fed",
			"fed",
			"hungry",
			"hungry",
			"starving",
		]);
	});

	test("a part of a point still counts as food", () => {
		expect([50.2, 0.2].map(petHunger)).toEqual(["fed", "hungry"]);
		expect([50.2, 0.2, -1, 120, Number.NaN].map(shownPetFood)).toEqual([
			51, 1, 0, 100, 0,
		]);
	});

	test("a full pet is empty after 8 hours of play", () => {
		expect(PET_FULL_MINUTES).toBe(480);
		expect(petFoodAfter(100, 240)).toBe(50);
		expect(petFoodAfter(100, 480)).toBe(0);
		expect(petFoodAfter(10, 480)).toBe(0);
		expect(petFoodAfter(10, -5)).toBe(10);
	});
});

describe("food", () => {
	test("every food fills something, up to a full pet", () => {
		expect(PET_FOOD_KEYS).toEqual([...PET_FOOD_KEYS].sort());
		for (const key of PET_FOOD_KEYS) {
			expect(PET_FOODS[key].fill).toBeGreaterThan(0);
			expect(PET_FOODS[key].fill).toBeLessThanOrEqual(100);
			expect(petFoodOf(petFoodFunction(key))).toBe(key);
		}
	});

	test("no other function is a food", () => {
		for (const fn of ["PetFood_", "PetFood_toString", "bread", "", null]) {
			expect(petFoodOf(fn)).toBeNull();
		}
	});

	test("a favourite fills half as much again, never past full", () => {
		expect(petFoodAfterMeal(0, "bread", "steak")).toBe(20);
		expect(petFoodAfterMeal(0, "bread", "bread")).toBe(30);
		expect(petFoodAfterMeal(90, "steak", "steak")).toBe(100);
	});

	test("a full pet takes nothing", () => {
		expect(isPetFull(99.5)).toBe(true);
		expect(isPetFull(99)).toBe(false);
		expect(petFoodAfterMeal(100, "bread", "bread")).toBeNull();
	});
});

describe("names", () => {
	test("trims, and joins spaces", () => {
		expect(checkPetName("  Mr   Bones ")).toEqual({
			name: "Mr Bones",
			ok: true,
		});
		expect(checkPetName("   ")).toEqual({ name: "", ok: true });
	});

	test("at most 32 letters and 63 bytes", () => {
		expect(checkPetName("a".repeat(32)).ok).toBe(true);
		expect(checkPetName("a".repeat(33)).ok).toBe(false);
		// Two bytes each: 31 fit, 32 are 64 bytes.
		expect(checkPetName("é".repeat(31)).ok).toBe(true);
		expect(checkPetName("é".repeat(32)).ok).toBe(false);
	});

	test("nothing that breaks a line, a string or a colour in game", () => {
		for (const name of ['a"b', "a\\b", "{red}Bob", "a\u0007b", "a\u200Bb"]) {
			expect(checkPetName(name)).toEqual({ ok: false });
		}
	});
});
