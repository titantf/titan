/// <reference types="bun" />

import { expect, mock, test } from "bun:test";
import { EGG_SPECIES } from "@hype/contracts/pets/species";

mock.module("@/env", () => ({
	ENV: {
		NEXT_PUBLIC_APP_URL: "https://titan.tf",
		SERVER_URL: "http://localhost",
	},
}));

const { loadPetSpecies, petSpeciesCard } = await import("./pet-species-model");

const [found] = EGG_SPECIES;
if (!found) {
	throw new Error("no species");
}
const species = { ...found, id: 7 };
const NUMBERS = {
	computedAt: "2026-12-28T00:00:00.000Z",
	exist: 1234,
	first: null,
	forSale: [],
	id: 7,
	owners: 56,
	rarities: [],
	seen: [],
};

test("the card has the number, how many there are and their owners", () => {
	const card = petSpeciesCard(species, NUMBERS);
	expect(card.title).toBe(species.name);
	expect(card.facts?.map(({ value }) => value)).toEqual([
		"#007",
		"1,234",
		"56",
	]);
});

test("numbers that are not counted yet are left out, not shown as 0", () => {
	for (const numbers of [null, { ...NUMBERS, computedAt: null }]) {
		expect(petSpeciesCard(species, numbers).facts).toEqual([
			{ label: "Number", value: "#007" },
		]);
	}
});

test("a name that is no pet has the default card", async () => {
	expect(await loadPetSpecies("no-such-pet")).toBeNull();
	expect(await loadPetSpecies(undefined)).toBeNull();
});
