// What the site shows of breeding (#2017): partners, the odds of a pair and the
// family tree, which stays whole when a pet is renamed, wrapped or gone.
//
// Run: bun test src/services/inventory/pets/breeding-views.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import {
	PET_BREEDING_HOURS,
	petBreedingPrice,
	petEggReadyAt,
} from "@hype/contracts/pets/breeding";
import {
	petBreedingOddsResponseSchema,
	petFamilyResponseSchema,
	petPartnersResponseSchema,
} from "@hype/contracts/pets/breeding-schemas";
import { PET_REST_DAYS } from "@hype/contracts/pets/rest";
import { InventoryItemModel } from "@hype/db";

import { createListing } from "../../market/listings";
import {
	actor,
	makePlayer,
	type Player,
	serialOfRow,
	setupHistoryDb,
} from "../history-test-helpers";
import { breedPets, hatchBredEgg } from "./breeding";
import { petPair } from "./breeding-rules";
import {
	breedingOdds,
	myBredEgg,
	petFamily,
	petPartners,
} from "./breeding-views";
import { sendPets } from "./expeditions";
import { givePet, TEST_GENES } from "./testing";

setupHistoryDb();

const DAY_MS = 86_400_000;
const NOW = new Date("2026-12-26T12:00:00Z");
const PRICE = petBreedingPrice(TEST_GENES, TEST_GENES);

let player: Player;

beforeEach(async () => {
	player = await makePlayer("breeder", { credits: 10_000_000 });
});

const female = (fields = {}) =>
	givePet(player, { gender: "female", ...fields });
const male = (fields = {}) => givePet(player, { gender: "male", ...fields });

/** Breed these two at `now` and hatch what comes out. */
async function young(petIds: string[], now: Date) {
	const { egg } = await breedPets(player, { petIds, price: PRICE }, now);
	const { pet } = await hatchBredEgg(player, egg.id, petEggReadyAt(now));
	return { id: pet.id, serial: await serialOfRow(pet.id) };
}

describe("partners", () => {
	test("are the pets of the other gender, those that can now first", async () => {
		const own = await female({ xp: 9000 });
		await female();
		const hungry = await male({ food: 0, xp: 9000 });
		const ready = await male({ xp: 60 });
		const answer = await petPartners(player.userId, own.id, NOW);
		expect(petPartnersResponseSchema.safeParse(answer).success).toBe(true);
		expect(answer.pet.id).toBe(own.id);
		expect(answer.reason).toBeNull();
		expect(answer.partners.map(({ pet, reason }) => [pet.id, reason])).toEqual([
			[ready.id, null],
			[hungry.id, "NOT_FED"],
		]);
	});

	test("are told for the owner of the pet only", async () => {
		const { id } = await female();
		const other = await makePlayer("other");
		await expect(petPartners(other.userId, id, NOW)).rejects.toMatchObject({
			code: "ITEM_NOT_FOUND",
		});
	});
});

test("the odds of a pair add up and say what both pay", async () => {
	const a = await female({ litters: 1 });
	const b = await male({ litters: 4 });
	const odds = breedingOdds(await petPair(player.userId, [a.id, b.id]));
	expect(petBreedingOddsResponseSchema.safeParse(odds).success).toBe(true);
	expect(odds).toMatchObject({
		hours: PET_BREEDING_HOURS,
		price: PRICE,
		restDays: [PET_REST_DAYS[1], null],
		species: [{ chancePct: 100, id: 1 }],
		unusualPct: 1,
	});
	const sum = odds.rarities.reduce((all, { chancePct }) => all + chancePct, 0);
	expect(sum).toBeCloseTo(100, 6);
	expect(JSON.stringify(odds)).not.toContain("hidden");
});

test("the egg that waits is shown to its player until it hatches", async () => {
	expect(await myBredEgg(player.userId)).toBeNull();
	const a = await female({ name: "Ada" });
	const b = await male();
	const { egg } = await breedPets(
		player,
		{ petIds: [a.id, b.id], price: PRICE },
		NOW
	);
	expect(await myBredEgg(player.userId)).toEqual(egg);
	expect(egg.parents.map(({ name }) => name)).toEqual(["Ada", ""]);
	await hatchBredEgg(player, egg.id, petEggReadyAt(NOW));
	expect(await myBredEgg(player.userId)).toBeNull();
});

test("the egg that waits still names a parent that is away", async () => {
	const [a, b] = [await female({ name: "Ada" }), await male({ name: "Bo" })];
	const petIds = [a.id, b.id];
	await breedPets(player, { petIds, price: PRICE }, NOW);
	await sendPets(player, { hours: 1, petIds: [a.id], place: "ctf_2fort" }, NOW);
	const egg = await myBredEgg(player.userId);
	expect(egg?.parents.map(({ name }) => name)).toEqual(["Ada", "Bo"]);
});

describe("the family tree", () => {
	test("shows parents, grandparents and young, also of pets that are gone", async () => {
		const [a, b] = [await female({ name: "Ada" }), await male()];
		const serials = await Promise.all([a, b].map(({ id }) => serialOfRow(id)));
		const first = await young([a.id, b.id], NOW);
		// Grown up, with the gender the test needs.
		await InventoryItemModel.updateOne(
			{ _id: first.id },
			{ $set: { "pet.gender": "female", "pet.grownAt": NOW } }
		);
		const mate = await male();
		const later = new Date(NOW.getTime() + 5 * DAY_MS);
		const price = petBreedingPrice(
			(await InventoryItemModel.findById(first.id).orFail().lean()).pet
				?.genes ?? TEST_GENES,
			TEST_GENES
		);
		const { egg } = await breedPets(
			player,
			{ petIds: [first.id, mate.id], price },
			later
		);
		const second = await hatchBredEgg(player, egg.id, petEggReadyAt(later));
		await InventoryItemModel.deleteOne({ _id: b.id });

		const tree = await petFamily(await serialOfRow(second.pet.id));
		expect(petFamilyResponseSchema.safeParse(tree).success).toBe(true);
		expect(tree.young).toEqual([]);
		expect(tree.parents.map(({ pet }) => pet.serial)).toEqual([
			first.serial,
			await serialOfRow(mate.id),
		]);
		const [own, partner] = tree.parents;
		expect(own?.parents.map((pet) => [pet.serial, pet.name])).toEqual([
			[serials[0] ?? 0, "Ada"],
			[serials[1] ?? 0, ""],
		]);
		expect(partner?.parents).toEqual([]);
		expect(JSON.stringify(tree)).not.toContain("hidden");

		const above = await petFamily(serials[0] ?? 0);
		expect(above.parents).toEqual([]);
		expect(above.young).toMatchObject([
			{ generation: 2, serial: first.serial },
		]);
	});

	test("keeps the names of parents on a trip and for sale", async () => {
		const [a, b] = [await female({ name: "Ada" }), await male({ name: "Bo" })];
		const { serial } = await young([a.id, b.id], NOW);
		const later = new Date(NOW.getTime() + 5 * DAY_MS);
		await sendPets(
			player,
			{ hours: 1, petIds: [a.id], place: "ctf_2fort" },
			later
		);
		await createListing(actor(player), b.id, 500);
		const { parents } = await petFamily(serial);
		expect(parents.map(({ pet }) => pet.name)).toEqual(["Ada", "Bo"]);
	});

	test("does not tell what is in a wrapped present", async () => {
		const [a, b] = [await female(), await male()];
		const { id, serial } = await young([a.id, b.id], NOW);
		expect((await petFamily(serial)).parents).toHaveLength(2);
		await InventoryItemModel.updateOne(
			{ _id: id },
			{ $set: { wrap: { at: NOW, by: player.userId } } }
		);
		expect(await petFamily(serial)).toEqual({ parents: [], young: [] });
	});

	test("is empty for a pet nobody bred and a number nobody has", async () => {
		const { id } = await female();
		const none = { parents: [], young: [] };
		expect(await petFamily(await serialOfRow(id))).toEqual(none);
		expect(await petFamily(999_999_999)).toEqual(none);
	});
});
