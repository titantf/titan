// The pet book (#2592): a species stays found after the pet was sold or traded
// away, a present nobody opened tells nothing, and the colours and effects are
// read from the copy wherever it is.
//
// Run: bun test src/services/inventory/pets/book.test.ts
import { describe, expect, test } from "bun:test";
import type { PetBookResponse } from "@hype/contracts/pets/api";
import { EGG_SPECIES } from "@hype/contracts/pets/species";
import { UNUSUAL_PET_EFFECTS } from "@hype/contracts/pets/unusual-list";
import { StoreItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { buyListing, createListing } from "../../market/listings";
import { acceptOffer } from "../../market/trades";
import { unwrapItem, wrapItem } from "../gift-wrap";
import { ensureGiftWrapItem, GIFT_WRAP_ID } from "../gift-wrap-item";
import {
	actor,
	giveCopy,
	makePlayer,
	type Player,
	rowIdOf,
	sendTrade,
	serialOfRow,
	setupHistoryDb,
} from "../history-test-helpers";
import { petBook } from "./book";
import { sendPets } from "./expeditions";
import { ensureAdoptedPetDef, petKinds, readPetKey } from "./pet-def";
import { givePet, TEST_GENES } from "./testing";

setupHistoryDb();

type Book = Omit<PetBookResponse, "owner">;

const SEAL = 1;
/** The tint of TEST_GENES. */
const BLUE = "74C0FC";
const BURNING_FLAMES = 13;

const speciesOf = (book: Book) =>
	book.species.flatMap(({ found, id, now }) => (found ? [{ id, now }] : []));
const coloursOf = (book: Book) =>
	book.colours.flatMap(({ colour, found }) => (found ? [colour] : []));
const raritiesOf = (book: Book) =>
	book.rarities.flatMap(({ found, rarity }) => (found ? [rarity] : []));
const effectsOf = (book: Book) => book.unusual.found.map(({ id }) => id);

/** All a blue, Rare, Unusual Seal fills in; `now` is how many are left. */
async function expectSeal(player: Player, now: number) {
	const book = await petBook(player.userId);
	expect(speciesOf(book)).toEqual([{ id: SEAL, now }]);
	expect(raritiesOf(book)).toEqual(["Rare"]);
	expect(coloursOf(book)).toEqual([BLUE]);
	expect(effectsOf(book)).toEqual([BURNING_FLAMES]);
}

async function expectEmpty(player: Player) {
	const book = await petBook(player.userId);
	expect(speciesOf(book)).toEqual([]);
	expect(raritiesOf(book)).toEqual([]);
	expect(coloursOf(book)).toEqual([]);
	expect(effectsOf(book)).toEqual([]);
}

describe("the pet book", () => {
	test("has a place for every kind, all empty at first", async () => {
		const ann = await makePlayer("ann");
		const book = await petBook(ann.userId);
		expect(book.species).toHaveLength(EGG_SPECIES.length);
		expect(book.rarities).toHaveLength(6);
		expect(book.colours).toHaveLength(11);
		expect(book.unusual.total).toBe(UNUSUAL_PET_EFFECTS.length);
		await expectEmpty(ann);
	});

	test("counts how many of a species the player has now", async () => {
		const ann = await makePlayer("ann");
		await givePet(ann, {}, BURNING_FLAMES);
		await expectSeal(ann, 1);
		await givePet(ann);
		await expectSeal(ann, 2);
	});

	test("keeps a pet that was traded away, and gives it to its new owner", async () => {
		const ann = await makePlayer("ann");
		const bob = await makePlayer("bob");
		const { id } = await givePet(ann, {}, BURNING_FLAMES);
		await acceptOffer(actor(bob), await sendTrade(ann, bob, [id]));
		await expectSeal(ann, 0);
		await expectSeal(bob, 1);
	});

	test("keeps a pet that is listed, then sold", async () => {
		const ann = await makePlayer("ann", { credits: 100_000 });
		const bob = await makePlayer("bob", { credits: 100_000 });
		const { id } = await givePet(ann, {}, BURNING_FLAMES);
		const listing = await createListing(actor(ann), id, 500);
		await expectSeal(ann, 0);
		await buyListing(actor(bob), listing.id);
		await expectSeal(ann, 0);
		await expectSeal(bob, 1);
	});

	test("a pet on an expedition is still the player's (#5941)", async () => {
		const ann = await makePlayer("ann");
		await givePet(ann);
		const { id } = await givePet(ann, {}, BURNING_FLAMES);
		await sendPets(
			ann,
			{ hours: 1, petIds: [id], place: "ctf_2fort" },
			new Date("2026-12-28T12:00:00Z")
		);
		await expectSeal(ann, 2);
	});

	test("tells nothing of a present until it is open", async () => {
		await ensureGiftWrapItem();
		const ann = await makePlayer("ann");
		const bob = await makePlayer("bob");
		const { id } = await givePet(ann, {}, BURNING_FLAMES);
		const serial = await serialOfRow(id);
		const paper = await StoreItemModel.findOne({
			legacyId: GIFT_WRAP_ID,
		}).orFail();
		await giveCopy(ann, paper._id);
		await wrapItem(ann, id);
		await expectSeal(ann, 0);
		await acceptOffer(actor(bob), await sendTrade(ann, bob, [id]));
		await expectEmpty(bob);
		await unwrapItem(bob, await rowIdOf(serial));
		await expectSeal(bob, 1);
		await expectSeal(ann, 0);
	});

	test("a pet without a tint or an effect fills no colour", async () => {
		const ann = await makePlayer("ann");
		await givePet(ann, {
			genes: { ...TEST_GENES, colour: { hidden: [0, 0], shown: 0 } },
		});
		const book = await petBook(ann.userId);
		expect(speciesOf(book)).toEqual([{ id: SEAL, now: 1 }]);
		expect(coloursOf(book)).toEqual([]);
		expect(effectsOf(book)).toEqual([]);
	});
});

test("a pet item's key says its species and rarity", async () => {
	const [seal] = EGG_SPECIES;
	if (!seal) {
		throw new Error("no species");
	}
	expect(readPetKey(`${seal.id}:Mythic`)).toEqual({
		adopted: false,
		rarity: "Mythic",
		species: seal,
	});
	for (const key of ["", "0:Common", `${seal.id}:Shiny`, "9999:Rare"]) {
		expect(readPetKey(key)).toBeNull();
	}
	const def = await withTransaction((session) =>
		ensureAdoptedPetDef(seal, session)
	);
	expect((await petKinds()).get(String(def._id))).toEqual({
		adopted: true,
		rarity: "Common",
		species: seal,
	});
});
