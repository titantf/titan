import { describe, expect, test } from "bun:test";

import { copyKey } from "../copy-key";
import { PETS_PUBLIC, type PetCopy } from "../pets";
import { petGrownAt } from "./age";
import { petCopySchema } from "./copy-schema";
import { type PetCopyView, petCopyView } from "./copy-view";
import { isPublicDoc, PETS_DOC } from "./docs";
import { PET_COLOURS, PET_EFFECTS, type PetGenes } from "./genes";
import { PET_NORMAL_SKINS } from "./picture";
import { PET_SPECIES } from "./species";
import {
	PET_COLOUR_NAMES,
	PET_EFFECT_NAMES,
	petBrief,
	petFacts,
	petLines,
	petLinesByBars,
	petPercent,
	petPerkText,
} from "./words";

const gene = (shown: number) => ({
	hidden: [7, 8] as [number, number],
	shown,
});

/** A blue, playful, Rare Seal of 110 % with a second skin and two perks. */
const GENES: PetGenes = {
	attack: gene(10),
	colour: gene(6),
	defence: gene(5),
	effect: gene(1),
	health: gene(8),
	mood: gene(1),
	perk1: gene(1),
	perk2: gene(2),
	size: gene(110),
	skin: gene(1),
	strength: gene(2),
};

const pet = (fields: Partial<PetCopy> = {}): PetCopy => ({
	born: new Date("2026-12-24T12:00:00Z"),
	food: 80,
	generation: 1,
	genes: GENES,
	name: "",
	parents: [],
	species: 1,
	xp: 3000,
	...fields,
});

const viewOf = (fields: Partial<PetCopy> = {}): PetCopyView => {
	const view = petCopyView(pet(fields));
	if (!view) {
		throw new Error("no such species");
	}
	return view;
};

/** Twelve days after it hatched. */
const NOW = new Date("2027-01-05T12:00:00Z");

const facts = (view: PetCopyView, now = NOW) =>
	Object.fromEntries(
		petFacts(view, now).map(({ label, text }) => [label, text])
	);

describe("the names of genes", () => {
	test("there is one for every colour and effect, none twice", () => {
		expect(PET_COLOUR_NAMES).toHaveLength(PET_COLOURS.length);
		expect(PET_EFFECT_NAMES).toHaveLength(PET_EFFECTS.length);
		expect(new Set(PET_COLOUR_NAMES).size).toBe(PET_COLOURS.length);
		expect(new Set(PET_EFFECT_NAMES).size).toBe(PET_EFFECTS.length);
	});
});

test("the normal skins are those of the species", () => {
	const special = [...PET_SPECIES.values()].filter(({ skin }) => skin !== 0);
	expect(PET_NORMAL_SKINS).toEqual(
		Object.fromEntries(special.map(({ id, skin }) => [id, skin]))
	);
});

describe("what is shown of a pet", () => {
	test("is what the API sends, without hidden genes", () => {
		const view = viewOf({ name: "Rex", parents: [11, 12] });
		expect(petCopySchema.parse(view)).toEqual(view);
		expect(JSON.stringify(view)).not.toContain("hidden");
		expect(JSON.stringify(view)).not.toContain("genes");
	});

	test("is nothing without a pet or for a species that is no more", () => {
		expect(petCopyView(null)).toBeNull();
		expect(petCopyView(pet({ species: 9999 }))).toBeNull();
	});

	test("reads as facts", () => {
		expect(
			facts(viewOf({ generation: 2, name: "Rex", parents: [11, 12] }))
		).toEqual({
			Age: "12 days old",
			Birthday: "24 December",
			Colour: "Blue",
			Effect: "Calm Snowfall",
			Gender: "♀ Female",
			Generation: "2",
			Hunger: "Fed",
			Level: "10",
			Name: expect.stringContaining("Rex"),
			Parents: "#11 and #12",
			Perks: "+2.7% XP, +1.8% credits",
			Personality: "Playful",
			Rarity: "Rare",
			Size: "110%",
			Skin: "Number 1",
			Species: "Seal",
		});
	});

	test("tells of its gender, a baby and a birthday (#2017)", () => {
		const born = new Date("2026-12-24T12:00:00Z");
		const baby = viewOf({ born, gender: "male", grownAt: petGrownAt(born) });
		const shown = (now: string) => facts(baby, new Date(now));
		expect(shown("2026-12-26T12:00:00Z")).toMatchObject({
			Age: "2 days old, a baby",
			Gender: "♂ Male",
		});
		expect(shown("2027-12-24T00:00:00Z").Age).toBe(
			"1 year old, birthday today"
		);
	});

	test("tells of its litters and its rest (#2017)", () => {
		const bred = viewOf({
			litters: 2,
			restsUntil: new Date("2027-01-09T12:00:00Z"),
		});
		expect(facts(bred).Litters).toBe("2 of 5, rests until 9 January");
		expect(petBrief(bred, NOW)).toContain("Litters: 2 of 5, rests until");
		expect(facts(viewOf())).not.toHaveProperty("Litters");
	});

	test("reads without them from a result that was kept before (#2017)", () => {
		const { born, gender, grownAt, litters, restsUntil, stats, ...kept } =
			viewOf();
		const old = kept as PetCopyView;
		expect(facts(old)).not.toHaveProperty("Age");
		expect(facts(old)).not.toHaveProperty("Gender");
		expect(facts(old)).not.toHaveProperty("Strength");
		expect(petBrief(old)).toStartWith("Level 10, ");
	});

	test("leaves out what a plain pet does not have", () => {
		const plain = facts(viewOf({ genes: {} }));
		expect(plain).toMatchObject({ Perks: "None", Size: "100%" });
		for (const label of [
			"Colour",
			"Effect",
			"Generation",
			"Name",
			"Parents",
			"Skin",
			"Title",
		]) {
			expect(plain).not.toHaveProperty(label);
		}
	});

	test("says what hunger does and keeps the perks of a fed pet", () => {
		expect(facts(viewOf({ food: 50 }))).toMatchObject({
			Hunger: "Hungry, half of its perks",
			Perks: "+2.7% XP, +1.8% credits",
		});
		expect(facts(viewOf({ food: 0 })).Hunger).toBe("Starving, no perks");
	});

	test("tells of an earned title it wears, and only of one it has", () => {
		const top = viewOf({ title: "level-10" });
		expect(facts(top)).toMatchObject({ Title: "Top Of The Class" });
		expect(petBrief(top)).toStartWith("Titled ");
		expect(viewOf({ title: "level-10", xp: 0 }).title).toBe("");
	});

	test("has its battle stats in plain text and not by their bars (#6861)", () => {
		const stats = "Attack 87, Defence 75, Health 108";
		expect(petLines(viewOf(), NOW)).toContain(stats);
		expect(petLinesByBars(viewOf(), NOW)).toEqual(
			petLines(viewOf(), NOW).filter((line) => line !== stats)
		);
	});

	test("fits in a sentence for a listing", () => {
		expect(petBrief(viewOf(), NOW)).toBe(
			"♀ Female, 12 days old, Level 10, Playful, Fed, +2.7% XP, +1.8% credits, Colour: Blue, Skin: Number 1, Size: 110%, Effect: Calm Snowfall"
		);
	});
});

test("perks are plain percent; less wear is a minus", () => {
	expect(petPercent(45)).toBe("4.5%");
	expect(petPercent(100)).toBe("10%");
	expect(petPerkText({ key: "wear", tenths: 30 })).toBe(
		"-3% custom weapon wear"
	);
});

test("two pets are never stacked as one copy", () => {
	const keys = [
		copyKey({ pet: viewOf({ name: "Rex" }) }),
		copyKey({ pet: viewOf({ name: "Max" }) }),
		copyKey({ pet: viewOf({ xp: 0 }) }),
		copyKey({}),
	];
	expect(new Set(keys).size).toBe(4);
});

test("only the pets page of the docs waits for the release", () => {
	expect(isPublicDoc("economy/loadout.mdx")).toBe(true);
	expect(isPublicDoc(PETS_DOC)).toBe(PETS_PUBLIC);
	expect(isPublicDoc(PETS_DOC.replace("/", "\\"))).toBe(PETS_PUBLIC);
});
