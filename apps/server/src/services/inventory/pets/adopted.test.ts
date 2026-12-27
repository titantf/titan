// The move of the adopted pets to items (#2012): everyone with a saved pet gets
// it once, whatever else runs, and nobody's own pet is taken off for it.
//
// Run: bun test src/services/inventory/pets/adopted.test.ts
import { describe, expect, test } from "bun:test";
import { LOADOUT_PRESETS } from "@hype/contracts/loadout-presets";
import { PET_SLOT_ID } from "@hype/contracts/pets";
import { petPerkKeys, petRarity, petSkin } from "@hype/contracts/pets/genes";
import { petSpecies } from "@hype/contracts/pets/species";
import { STAFF_PET_SPECIES } from "@hype/contracts/pets/staff";
import {
	AdoptedPetMoveModel,
	InventoryItemModel,
	LoadoutSlotModel,
	NotificationModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import {
	makePlayer,
	type Player,
	setupHistoryDb,
} from "../history-test-helpers";
import { equipItem } from "../loadout";
import { addPreset, deletePreset } from "../presets/edit";
import {
	clearMovedChoices,
	countAdoptedPets,
	moveAdoptedPets,
} from "./adopted";
import { givePet } from "./testing";

setupHistoryDb();

/** A free species and one that needed Titan+ (pets.cfg). */
const FREE = 1;
const PLUS = 119;
const SPY = 54;
const [STAFF = 0] = STAFF_PET_SPECIES;
const NO_SUCH_PET = 250;

/** A player who picked pet `petType` with !pets. */
async function adopter(
	name: string,
	petType: number,
	more: Record<string, unknown> = {}
): Promise<Player> {
	const player = await makePlayer(name);
	await ProfileModel.updateOne(
		{ userId: player.userId },
		{
			$set: {
				"gameSettings.petType": petType,
				"gameSettingsUpdatedAt.petType": new Date("2026-05-01T00:00:00Z"),
				...more,
			},
		}
	);
	return player;
}

const petsOf = (player: Player) =>
	InventoryItemModel.find({ userId: player.userId }).lean();

const slotsOf = (player: Player) =>
	LoadoutSlotModel.find({ slot: PET_SLOT_ID, userId: player.userId }).lean();

describe("the move", () => {
	test("gives a Common pet of the same species that stays with its owner", async () => {
		const player = await adopter("Ann", FREE);
		expect(await moveAdoptedPets()).toEqual({
			backedUp: 1,
			errors: 0,
			given: 1,
			worn: 1,
		});
		const [copy, ...others] = await petsOf(player);
		expect(others).toEqual([]);
		const genes = copy?.pet?.genes ?? {};
		expect(copy?.pet).toMatchObject({ name: "", species: FREE, xp: 0 });
		expect(petRarity(genes)).toBe("Common");
		expect(petPerkKeys(genes)).toEqual([]);
		expect(copy?.unusual ?? null).toBeNull();
		expect(await StoreItemModel.findById(copy?.itemId).lean()).toMatchObject({
			isGiftable: false,
			isMarketable: false,
			isTradable: false,
			name: petSpecies(FREE)?.name,
			price: 0,
			quality: "Common",
			type: "Pet",
		});
		expect(
			await NotificationModel.countDocuments({ recipientId: player.userId })
		).toBe(1);
	});

	test("puts it in every empty Pet slot", async () => {
		const player = await adopter("Ann", FREE);
		await moveAdoptedPets();
		const [copy] = await petsOf(player);
		const slots = await slotsOf(player);
		expect(slots).toHaveLength(LOADOUT_PRESETS);
		for (const slot of slots) {
			expect(String(slot.inventoryId)).toBe(String(copy?._id));
		}
	});

	test("goes by the player's own list of presets (#2024)", async () => {
		const player = await adopter("Ann", FREE);
		await deletePreset(player, 3);
		const added = await addPreset(player);
		await moveAdoptedPets();
		const presets = (await slotsOf(player)).map(({ preset }) => preset);
		expect(presets.sort((one, two) => one - two)).toEqual([
			0,
			1,
			2,
			4,
			5,
			6,
			7,
			added.id,
		]);
	});

	test("leaves a pet that is in the slot alone", async () => {
		const player = await adopter("Ann", FREE);
		const own = await givePet(player);
		await equipItem(player, own.id, 0, PET_SLOT_ID);
		expect(await moveAdoptedPets()).toMatchObject({ given: 1 });
		const slots = await slotsOf(player);
		const first = slots.find((slot) => slot.preset === 0);
		expect(String(first?.inventoryId)).toBe(own.id);
		expect(await petsOf(player)).toHaveLength(2);
	});

	test("a second run gives nothing", async () => {
		const player = await adopter("Ann", FREE);
		await moveAdoptedPets();
		expect(await moveAdoptedPets()).toEqual({
			backedUp: 0,
			errors: 0,
			given: 0,
			worn: 0,
		});
		expect(await petsOf(player)).toHaveLength(1);
	});

	test("another pet picked after the move gives no second item", async () => {
		const player = await adopter("Ann", FREE);
		await moveAdoptedPets();
		await ProfileModel.updateOne(
			{ userId: player.userId },
			{ $set: { "gameSettings.petType": PLUS } }
		);
		expect(await moveAdoptedPets()).toMatchObject({ given: 0 });
		expect(await petsOf(player)).toHaveLength(1);
	});

	test("two runs at once give one pet each", async () => {
		const players = [
			await adopter("Ann", FREE),
			await adopter("Bob", FREE),
			await adopter("Cat", PLUS),
		];
		const runs = await Promise.all([
			moveAdoptedPets(),
			moveAdoptedPets(),
			moveAdoptedPets(),
		]);
		// A run that lost a race on the slot or the item tries again next time.
		await moveAdoptedPets();
		expect(runs.reduce((sum, run) => sum + run.given, 0)).toBeLessThan(4);
		const pets = await Promise.all(players.map(petsOf));
		expect(pets.map((list) => list.length)).toEqual([1, 1, 1]);
		expect(await countAdoptedPets()).toMatchObject({ match: true, pets: 3 });
	});

	test("a Titan+ pet counts when Titan+ ended, and without it", async () => {
		const ended = await adopter("Ann", PLUS, {
			plusUntil: new Date("2026-01-01T00:00:00Z"),
		});
		const never = await adopter("Bob", PLUS);
		await moveAdoptedPets();
		const pets = await Promise.all([petsOf(ended), petsOf(never)]);
		expect(pets.map(([copy]) => copy?.pet?.species)).toEqual([PLUS, PLUS]);
	});

	test("keeps the breed and a name that is allowed", async () => {
		const player = await adopter("Ann", FREE, {
			"gameSettings.petName": "Sir Flop",
			"gameSettings.petSkin": 2,
		});
		const other = await adopter("Bob", FREE, {
			"gameSettings.petName": "Unnamed Fella",
			"gameSettings.petSkin": 49,
		});
		await moveAdoptedPets();
		const species = petSpecies(FREE);
		const [copy] = await petsOf(player);
		const [plain] = await petsOf(other);
		expect(copy?.pet?.name).toBe("Sir Flop");
		expect(species && petSkin(copy?.pet?.genes ?? {}, species)).toBe(2);
		expect(plain?.pet?.name).toBe("");
		expect(species && petSkin(plain?.pet?.genes ?? {}, species)).toBe(
			species?.skin ?? null
		);
	});

	test("a zombie Spy stays one: the old choice is a place, not the model's number (#2672)", async () => {
		const player = await adopter("Ann", SPY, { "gameSettings.petSkin": 5 });
		await moveAdoptedPets();
		const species = petSpecies(SPY);
		const [copy] = await petsOf(player);
		expect(species && petSkin(copy?.pet?.genes ?? {}, species)).toBe(23);
	});

	test("keeps the old choice as it was", async () => {
		const player = await adopter("Ann", PLUS, {
			"gameSettings.petDye": 12,
			"gameSettings.petSkin": 3,
		});
		await moveAdoptedPets();
		expect(
			await AdoptedPetMoveModel.findById(player.userId).lean()
		).toMatchObject({
			chosenAt: new Date("2026-05-01T00:00:00Z"),
			dye: 12,
			skin: 3,
			species: PLUS,
			state: "given",
		});
	});
});

describe("who is not moved", () => {
	test("a number that no pet has gives nothing and stops nobody", async () => {
		const unknown = await adopter("Ann", NO_SUCH_PET);
		const known = await adopter("Bob", FREE);
		expect(await moveAdoptedPets()).toMatchObject({ errors: 0, given: 1 });
		expect(await petsOf(unknown)).toEqual([]);
		expect(await petsOf(known)).toHaveLength(1);
		expect(await countAdoptedPets()).toMatchObject({ match: true, unknown: 1 });
	});

	test("a staff pet, until they pick another one", async () => {
		const staff = await adopter("Ann", STAFF);
		await makePlayer("Bob");
		expect(await moveAdoptedPets()).toMatchObject({ given: 0 });
		expect(await countAdoptedPets()).toMatchObject({ players: 0, staff: 1 });
		await ProfileModel.updateOne(
			{ userId: staff.userId },
			{ $set: { "gameSettings.petType": FREE } }
		);
		expect(await moveAdoptedPets()).toMatchObject({ given: 1 });
		expect(await countAdoptedPets()).toMatchObject({ players: 1, staff: 0 });
	});

	test("the job's run looks only at who played lately, and finds a late choice", async () => {
		const since = new Date("2026-12-01T00:00:00Z");
		const away = await adopter("Ann", FREE, {
			lastPlayedAt: new Date("2026-11-01T00:00:00Z"),
		});
		const back = await adopter("Bob", FREE, {
			lastPlayedAt: new Date("2026-12-02T00:00:00Z"),
		});
		expect(await moveAdoptedPets({ playedSince: since })).toMatchObject({
			given: 1,
		});
		expect(await petsOf(away)).toEqual([]);
		expect(await petsOf(back)).toHaveLength(1);
	});
});

describe("the old choice after the move", () => {
	const settingsOf = async (player: Player) =>
		await ProfileModel.findOne(
			{ userId: player.userId },
			{ gameSettings: 1, gameSettingsUpdatedAt: 1 }
		).lean<{
			gameSettings: Record<string, unknown>;
			gameSettingsUpdatedAt: Record<string, Date>;
		}>();

	test("comes off the account once the item is given, and the row keeps it", async () => {
		const player = await adopter("Ann", PLUS, {
			"gameSettings.petDye": 4,
			"gameSettings.petName": "Sir Flop",
		});
		expect(await clearMovedChoices()).toBe(0);
		const before = new Date();
		await moveAdoptedPets();
		expect(await clearMovedChoices()).toBe(1);
		expect(await clearMovedChoices()).toBe(0);

		const saved = await settingsOf(player);
		expect(saved?.gameSettings).toMatchObject({
			petDye: 0,
			petName: "",
			petSkin: 0,
			petType: 0,
		});
		// Newer than the cookie of any game server, so that one loses.
		expect(
			saved?.gameSettingsUpdatedAt.petType?.getTime()
		).toBeGreaterThanOrEqual(before.getTime());
		expect(
			await AdoptedPetMoveModel.findById(player.userId).lean()
		).toMatchObject({ dye: 4, name: "Sir Flop", species: PLUS });
		expect(await countAdoptedPets()).toMatchObject({ match: true, players: 1 });
		expect(await moveAdoptedPets()).toMatchObject({ given: 0 });
		expect(await petsOf(player)).toHaveLength(1);
	});

	test("a staff pet and a number that no pet has stay", async () => {
		const staff = await adopter("Ann", STAFF);
		const unknown = await adopter("Bob", NO_SUCH_PET);
		const later = await adopter("Cat", FREE);
		await moveAdoptedPets();
		await ProfileModel.updateOne(
			{ userId: later.userId },
			{ $set: { "gameSettings.petType": STAFF } }
		);
		expect(await clearMovedChoices()).toBe(0);
		const kept = await Promise.all([staff, unknown, later].map(settingsOf));
		expect(kept.map((saved) => saved?.gameSettings.petType)).toEqual([
			STAFF,
			NO_SUCH_PET,
			STAFF,
		]);
	});
});

describe("the counts", () => {
	test("write nothing, and match only after the move", async () => {
		await adopter("Ann", FREE);
		await adopter("Bob", PLUS);
		await adopter("Cat", STAFF);
		expect(await countAdoptedPets()).toEqual({
			match: false,
			pets: 0,
			players: 2,
			staff: 1,
			unknown: 0,
			waiting: 2,
		});
		expect(await AdoptedPetMoveModel.countDocuments()).toBe(0);
		expect(await InventoryItemModel.countDocuments()).toBe(0);
		await moveAdoptedPets();
		expect(await countAdoptedPets()).toEqual({
			match: true,
			pets: 2,
			players: 2,
			staff: 1,
			unknown: 0,
			waiting: 0,
		});
	});
});
