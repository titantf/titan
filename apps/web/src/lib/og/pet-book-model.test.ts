/// <reference types="bun" />

import { expect, mock, test } from "bun:test";
import type { PetBookResponse } from "@hype/contracts/pets/api";

import type { OwnerReads } from "./inventory-model";

mock.module("@/env", () => ({
	ENV: {
		NEXT_PUBLIC_APP_URL: "https://titan.tf",
		SERVER_URL: "http://localhost",
	},
}));

const { loadPetBook, petBookCard } = await import("./pet-book-model");

const BOOK: PetBookResponse = {
	colours: [
		{ colour: "74C0FC", found: true },
		{ colour: "FF8787", found: false },
	],
	owner: {
		avatar: "https://avatars.steamstatic.com/a_full.jpg",
		isOwner: false,
		maxSlots: 300,
		name: "#ff0000Heavy",
		privateInventory: false,
		privateProfile: false,
		steamId: "76561198000000001",
	},
	rarities: [{ found: true, rarity: "Rare" }],
	species: [
		{ found: true, id: 1, name: "Balloonicorn", now: 0 },
		{ found: true, id: 2, name: "Seal", now: 2 },
		{ found: false, id: 3, name: "Bread Monster", now: 0 },
	],
	unusual: { found: [{ id: 13, name: "Burning Flames" }], total: 363 },
};
const OPEN: OwnerReads = { bans: { active: false, items: [], total: 0 } };

test("shows how much of the book is filled in, the pets they have first", () => {
	expect(petBookCard(BOOK, OPEN)).toMatchObject({
		alt: "Heavy's pet book on titan.tf: 2 of 3 species found",
		art: {
			items: [
				{ src: "art/pets/items/seal.webp" },
				{ src: "art/pets/items/balloonicorn.webp" },
			],
			kind: "items",
		},
		facts: [
			{ label: "Species", value: "2" },
			{ label: "Colours", value: "1" },
			{ label: "Unusual effects", value: "1" },
		],
		text: "2 of 3 species found.",
	});
});

test("an empty book shows the avatar", () => {
	expect(petBookCard({ ...BOOK, species: [] }, OPEN)?.art.kind).toBe("avatar");
});

test("a private player and a failed ban read give no card", () => {
	const hidden = { ...BOOK.owner, privateProfile: true };
	expect(petBookCard({ ...BOOK, owner: hidden }, OPEN)).toBeNull();
	expect(petBookCard(BOOK, { bans: null })).toBeNull();
});

test("an address without a player is answered without a read", async () => {
	expect(await loadPetBook(undefined)).toBeNull();
	expect(await loadPetBook("me")).toBeNull();
});
