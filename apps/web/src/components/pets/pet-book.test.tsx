/// <reference types="bun" />
// The pet book and the pet boards (#2592): a found species reads as found, an
// empty place says so, and each board has a link of its own.
import { expect, test } from "bun:test";
import type { PetBookResponse } from "@hype/contracts/pets/api";
import type { PetsLeaderboard } from "@hype/contracts/pets/boards";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { petBoardHref, petBoardOf } from "./pet-board-switch";
import { PetBoardTable } from "./pet-boards";
import { PetBookParts } from "./pet-book";
import { OwnPetsPanel } from "./petdex/own-copies";

const BOOK: PetBookResponse = {
	colours: [
		{ colour: "74C0FC", found: true },
		{ colour: "FF8787", found: false },
	],
	owner: {
		avatar: "",
		isOwner: true,
		maxSlots: 100,
		name: "Ann",
		privateInventory: false,
		privateProfile: false,
		steamId: "76561198000000001",
	},
	rarities: [
		{ found: true, rarity: "Rare" },
		{ found: false, rarity: "Mythic" },
	],
	species: [
		{ found: true, id: 1, name: "Seal", now: 2 },
		{ found: true, id: 2, name: "Balloonicorn", now: 0 },
		{ found: false, id: 3, name: "Bread Monster", now: 0 },
	],
	unusual: { found: [{ id: 13, name: "Burning Flames" }], total: 363 },
};

const html = (node: React.ReactNode) =>
	renderWithSwitches(node, allSwitches(true));

test("the book says of each species whether it was found", () => {
	const page = html(<PetBookParts book={BOOK} />);
	expect(page).toContain("Seal, 2 copies, found");
	expect(page).toContain(
		"Balloonicorn, found before, not in the inventory now"
	);
	expect(page).toContain("Bread Monster, not found yet");
	expect(page).toContain("Burning Flames");
});

test("the page of a species tells of a pet that is away (#5941)", () => {
	const own = (out: number) =>
		html(<OwnPetsPanel name="Seal" out={out} pets={[]} total={0} />);
	expect(own(0)).toContain("You have no Seal now.");
	expect(own(0)).not.toContain("My pets");
	expect(own(1)).toContain("You have no Seal at home now.");
	expect(own(1)).toContain("1 pet is on an expedition");
});

const player = {
	avatar: "",
	name: "Ann",
	nameColor: "",
	steamId: "76561198000000001",
};
const pet = {
	name: "Rex",
	rarity: "Mythic",
	speciesName: "Seal",
	unusual: { id: 13, name: "Burning Flames" },
} as const;
const BOARDS: PetsLeaderboard = {
	computedAt: "2027-01-02T12:00:00.000Z",
	level: [{ level: 10, pet, player, rank: 1, xp: 3000 }],
	rarest: [{ oneIn: 16_667, pet, player, rank: 1 }],
	species: [{ found: 12, player, rank: 1 }],
	speciesTotal: 161,
};

test("each board shows its own figure", () => {
	expect(html(<PetBoardTable board="level" data={BOARDS} />)).toContain("Rex");
	expect(html(<PetBoardTable board="rarest" data={BOARDS} />)).toContain(
		"1 in 16.6K"
	);
	expect(html(<PetBoardTable board="species" data={BOARDS} />)).toContain(
		"12 of 161"
	);
});

test("the highest level is the plain page", () => {
	expect(petBoardOf("")).toBe("level");
	expect(petBoardOf("money")).toBe("level");
	expect(petBoardOf("rarest")).toBe("rarest");
	expect(petBoardHref("level")).toBe("/pets/leaderboards");
	expect(petBoardHref("species")).toBe("/pets/leaderboards?board=species");
});
