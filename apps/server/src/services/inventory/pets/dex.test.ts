// The numbers of the Petdex (#3608): pets by rarity, players who have one, the
// first finder, the Market and the viewer's own.
//
// Run: bun test src/services/inventory/pets/dex.test.ts
import { describe, expect, test } from "bun:test";
import { EGG_SPECIES, type PetSpecies } from "@hype/contracts/pets/species";
import {
	BankItemModel,
	InventoryItemModel,
	MarketListingModel,
	mongoose,
	ProfileModel,
} from "@hype/db";

import { acceptOffer } from "../../market/trades";
import {
	actor,
	makePlayer,
	sendTrade,
	setupHistoryDb,
} from "../history-test-helpers";
import { myPetsOf, readPetDex, readPetDexSpecies, refreshPetDex } from "./dex";
import { sendPets } from "./expeditions";
import { PETS_BOARD_REFRESH_MS } from "./leaderboard";
import { givePet, TEST_GENES } from "./testing";

setupHistoryDb();

function speciesAt(index: number): PetSpecies {
	const species = EGG_SPECIES[index];
	if (!species) {
		throw new Error(`no species at ${index}`);
	}
	return species;
}
const SEAL = speciesAt(0);
const OTHER = speciesAt(1);

const MYTHIC = {
	...TEST_GENES,
	strength: { hidden: [0, 0] as [number, number], shown: 5 },
};

describe("the Petdex", () => {
	test("answers before the first count", async () => {
		expect(await readPetDex()).toEqual({ computedAt: null, species: [] });
		expect(await readPetDexSpecies(SEAL)).toEqual({
			computedAt: null,
			exist: 0,
			first: null,
			forSale: [],
			id: SEAL.id,
			owners: 0,
			rarities: [],
			seen: [],
		});
	});

	test("counts the pets of each rarity and the players who have one", async () => {
		const ann = await makePlayer("ann");
		const bob = await makePlayer("bob");
		await givePet(ann);
		await givePet(ann, { genes: MYTHIC });
		await givePet(bob);
		await refreshPetDex();
		const { species } = await readPetDex();
		expect(species).toEqual([
			{
				exist: 3,
				id: SEAL.id,
				owners: 2,
				rarities: [
					{ count: 2, rarity: "Rare" },
					{ count: 1, rarity: "Mythic" },
				],
			},
		]);
	});

	test("a pet on the Market still counts, and is for sale", async () => {
		const ann = await makePlayer("ann");
		const { id, itemId } = await givePet(ann);
		// A listing takes the pet out of the inventory.
		await InventoryItemModel.deleteOne({ _id: id });
		await MarketListingModel.create({
			itemId,
			price: 600,
			sellerId: ann.userId,
			status: "active",
		});
		await refreshPetDex();
		expect(await readPetDexSpecies(SEAL)).toMatchObject({
			exist: 1,
			forSale: [
				{ itemId: String(itemId), listed: 1, lowest: 600, rarity: "Rare" },
			],
			owners: 1,
		});
	});

	test("a pet on an expedition still counts, a stray does not", async () => {
		const ann = await makePlayer("ann");
		const { id, itemId } = await givePet(ann);
		await sendPets(
			ann,
			{ hours: 1, petIds: [id], place: "ctf_2fort" },
			new Date("2026-12-28T12:00:00Z")
		);
		const bob = await makePlayer("bob");
		await BankItemModel.create({
			itemId,
			locked: true,
			lockRef: { refId: new mongoose.Types.ObjectId(), refType: "StrayPet" },
			userId: bob.userId,
		});
		await refreshPetDex();
		expect(await readPetDexSpecies(SEAL)).toMatchObject({
			exist: 1,
			owners: 1,
			rarities: [{ count: 1, rarity: "Rare" }],
		});
	});

	test("the first finder stays the first after a trade", async () => {
		const ann = await makePlayer("ann");
		const bob = await makePlayer("bob");
		const { id } = await givePet(ann);
		await givePet(bob);
		await acceptOffer(actor(bob), await sendTrade(ann, bob, [id]));
		await refreshPetDex();
		const { first, owners } = await readPetDexSpecies(SEAL);
		expect(first?.player?.name).toBe("ann");
		expect(owners).toBe(1);
	});

	test("a first finder who hides has no name, from the moment they hide", async () => {
		const ann = await makePlayer("ann");
		await givePet(ann);
		await refreshPetDex();
		expect((await readPetDexSpecies(SEAL)).first?.player?.name).toBe("ann");
		await ProfileModel.updateOne(
			{ userId: ann.userId },
			{ $set: { "settings.privateInventory": true } }
		);
		const { first } = await readPetDexSpecies(SEAL);
		expect(first?.player).toBeNull();
		expect(first?.at).toBeString();
	});

	test("your own pets of a species only, the highest level first", async () => {
		const ann = await makePlayer("ann");
		await givePet(ann, { name: "Low", xp: 10 });
		await givePet(ann, { name: "High", xp: 500 });
		await givePet(ann, { species: OTHER.id });
		await givePet(await makePlayer("bob"));
		const { pets, total } = await myPetsOf(ann.userId, SEAL);
		expect(pets.map(({ name }) => name)).toEqual(["High", "Low"]);
		expect(total).toBe(2);
	});

	test("counts again after an hour, not before", async () => {
		const now = new Date("2027-01-02T15:00:00.000Z");
		await givePet(await makePlayer("ann"));
		expect(await refreshPetDex(now)).toMatchObject({
			refreshed: true,
			rows: 1,
		});
		const soon = new Date(now.getTime() + PETS_BOARD_REFRESH_MS - 1);
		expect((await refreshPetDex(soon)).refreshed).toBe(false);
		const later = new Date(now.getTime() + PETS_BOARD_REFRESH_MS);
		expect((await refreshPetDex(later)).refreshed).toBe(true);
	});
});
