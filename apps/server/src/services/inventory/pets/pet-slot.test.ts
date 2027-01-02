// The Pet slot (#1608): one exact copy per preset, never random and never
// another pet of the same item, empty when the copy leaves, and what the game
// reads of it.
//
// Run: bun test src/services/inventory/pets/pet-slot.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import {
	PET_SLOT_ID,
	PET_SLOT_KEY,
	PETS_PUBLIC,
	type PetCopy,
} from "@hype/contracts/pets";
import {
	isPetBirthday,
	PET_BABY_DAYS,
	petGrownAt,
} from "@hype/contracts/pets/age";
import { petBattleStats } from "@hype/contracts/pets/battle-stats";
import {
	GameCosmeticsModel,
	InventoryItemModel,
	LoadoutSlotModel,
	StoreItemModel,
} from "@hype/db";
import { LOADOUT_SLOTS, LoadoutSectionSchema } from "@hype/game-contract";

import { loadLoadoutSection } from "../../game/items/loadout-section";
import {
	giveCopy,
	makePlayer,
	type Player,
	setupHistoryDb,
} from "../history-test-helpers";
import {
	equipItem,
	pruneLoadout,
	randomizeSlot,
	unequipSlot,
} from "../loadout";
import { getLoadout, getLoadoutSlot } from "../loadout-read";
import { myPets } from "./list";
import { setPetLook } from "./look";
import { givePet, testPet } from "./testing";

setupHistoryDb();

let player: Player;

beforeEach(async () => {
	player = await makePlayer("holder");
});

const wear = (id: string, preset = 0) =>
	equipItem(player, id, preset, PET_SLOT_ID);

/** The Pet slot of a preset as the game reads it. */
async function gameSlot(preset = 0, plusUntil?: Date) {
	const section = await loadLoadoutSection({
		profile: { gameSettings: { loadoutPreset: preset }, plusUntil } as never,
		userId: player.userId,
	});
	return LoadoutSectionSchema.parse(section).slots[PET_SLOT_KEY];
}

const petSlots = () =>
	LoadoutSlotModel.countDocuments({
		slot: PET_SLOT_ID,
		userId: player.userId,
	});

const change = (id: string, fields: Partial<PetCopy>) =>
	InventoryItemModel.updateOne(
		{ _id: id },
		{
			$set: Object.fromEntries(
				Object.entries(fields).map(([key, value]) => [`pet.${key}`, value])
			),
		}
	);

describe("what the game reads", () => {
	test("is the pet, with its perks at work", async () => {
		const { id } = await givePet(player, { name: "Rex" });
		await wear(id);
		expect(LOADOUT_SLOTS[PET_SLOT_KEY]?.id).toBe(PET_SLOT_ID);
		const slot = await gameSlot();
		expect(slot).toMatchObject({ quality: "Rare", type: "Pet" });
		expect(slot?.pet).toEqual({
			birthday: isPetBirthday(testPet().born, new Date()),
			born: Math.floor(testPet().born.getTime() / 1000),
			colour: "74C0FC",
			copy: id,
			effect: "unusual_calmsnowfall_parent",
			gender: "female",
			grownAt: 0,
			hunger: "fed",
			level: 10,
			mood: "playful",
			name: "Rex",
			perks: { credits: 18, xp: 27 },
			size: 110,
			skin: 1,
			species: 1,
			stats: petBattleStats(testPet()),
			title: "",
			titleColour: "",
			titleEffect: "",
		});
	});

	test("tells when a baby is grown up (#2017)", async () => {
		const born = new Date();
		const { id } = await givePet(player, {
			born,
			gender: "male",
			grownAt: petGrownAt(born),
		});
		await wear(id);
		const pet = (await gameSlot())?.pet;
		expect(pet).toMatchObject({ birthday: false, gender: "male" });
		const days = ((pet?.grownAt ?? 0) - born.getTime() / 1000) / 86_400;
		expect(days).toBeCloseTo(PET_BABY_DAYS, 3);
	});

	test("follows its hunger: half of the perks, then none", async () => {
		const { id } = await givePet(player);
		await wear(id);
		await change(id, { food: 50 });
		expect((await gameSlot())?.pet).toMatchObject({
			hunger: "hungry",
			perks: { credits: 9, xp: 13 },
		});
		await change(id, { food: 0 });
		const starving = (await gameSlot())?.pet;
		expect(starving?.hunger).toBe("starving");
		expect(starving?.perks).toEqual({});
	});

	test("has no slot for a species that is no more", async () => {
		const { id } = await givePet(player);
		await wear(id);
		await change(id, { species: 9999 });
		expect(await gameSlot()).toBeUndefined();
	});
});

describe("the look", () => {
	const SCOUT = 46;
	const YETI = 55;
	const later = () => new Date(Date.now() + 60_000);

	test("is the skin its owner picked, for whichever pet is worn", async () => {
		const rex = await givePet(player, { name: "Rex" });
		const pip = await givePet(player, { name: "Pip" });
		await wear(rex.id, 0);
		await wear(pip.id, 1);
		await setPetLook(player, undefined, SCOUT);
		for (const [preset, name] of ["Rex", "Pip"].entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: two presets, one after the other
			expect((await gameSlot(preset))?.pet).toMatchObject({
				look: SCOUT,
				name,
				species: 1,
			});
		}
		await setPetLook(player, undefined, null);
		expect((await gameSlot())?.pet).not.toHaveProperty("look");
	});

	test("is its own again when Titan+ ends, and the pick waits", async () => {
		const { id } = await givePet(player);
		await wear(id);
		await setPetLook(player, later(), YETI);
		expect((await gameSlot(0, later()))?.pet?.look).toBe(YETI);
		const ended = new Date(Date.now() - 1000);
		expect((await gameSlot(0, ended))?.pet).toBeDefined();
		expect((await gameSlot(0, ended))?.pet?.look).toBeUndefined();
		expect((await gameSlot())?.pet?.look).toBeUndefined();
		expect((await gameSlot(0, later()))?.pet?.look).toBe(YETI);
	});

	test("is told with the pets, in the colour of the worn one (#6996)", async () => {
		const shown = async (plusUntil?: Date) =>
			(await myPets(player.userId, 1, plusUntil)).look;
		await setPetLook(player, undefined, SCOUT);
		expect(await shown()).toBeNull();
		const { id } = await givePet(player);
		await wear(id);
		expect(await shown()).toEqual({
			colour: "74C0FC",
			skin: 0,
			species: SCOUT,
			speciesName: "Scout",
		});
		await setPetLook(player, later(), YETI);
		expect(await shown()).toBeNull();
		expect((await shown(later()))?.species).toBe(YETI);
	});

	test("is never a skin that a pet cannot have", async () => {
		const { id } = await givePet(player);
		await wear(id);
		await setPetLook(player, undefined, SCOUT);
		await GameCosmeticsModel.updateOne(
			{ steamId: player.steamId },
			{ $set: { petLook: "models/player/civilian/civilian.mdl" } }
		);
		expect((await gameSlot())?.pet?.look).toBeUndefined();
	});
});

describe("the copy", () => {
	test("is its own in every preset", async () => {
		const first = await givePet(player, { name: "One" });
		const second = await givePet(player, { name: "Two" });
		expect(second.itemId).toEqual(first.itemId);
		await wear(first.id, 0);
		await wear(second.id, 1);
		expect((await gameSlot(0))?.pet?.name).toBe("One");
		expect((await gameSlot(1))?.pet?.name).toBe("Two");
		expect(await gameSlot(2)).toBeUndefined();
	});

	test("leaves the slot empty when it is gone, whatever pets are left", async () => {
		const first = await givePet(player, { name: "One" });
		const second = await givePet(player, { name: "Two" });
		await wear(first.id, 0);
		await wear(first.id, 1);
		await wear(second.id, 2);
		await InventoryItemModel.deleteOne({ _id: first.id });
		// Even before the slot is cleared no other pet stands in.
		expect(await gameSlot(0)).toBeUndefined();
		await pruneLoadout(player.userId, { itemIds: [first.itemId] });
		expect(await petSlots()).toBe(1);
		expect((await gameSlot(2))?.pet?.name).toBe("Two");
	});

	test("leaves the slot when it is a wrapped present", async () => {
		const { id, itemId } = await givePet(player);
		await wear(id);
		await InventoryItemModel.updateOne(
			{ _id: id },
			{ $set: { wrap: { at: new Date(), by: player.userId } } }
		);
		expect(await gameSlot()).toBeUndefined();
		await pruneLoadout(player.userId, { itemIds: [itemId] });
		expect(await petSlots()).toBe(0);
	});

	test("comes off when its owner takes it off", async () => {
		const { id } = await givePet(player);
		await wear(id);
		await unequipSlot(player, 0, PET_SLOT_ID);
		expect(await gameSlot()).toBeUndefined();
	});
});

describe("the slot refuses", () => {
	test("a random pet", async () => {
		await givePet(player);
		const random = randomizeSlot(player, 0, PET_SLOT_ID);
		await expect(random).rejects.toMatchObject({ code: "NOT_RANDOM" });
	});

	test("food, eggs and a Pet item that is no pet", async () => {
		const items = await StoreItemModel.create(
			["Pet Food", "Pet Egg", "Pet"].map((type) => ({
				name: `No ${type}`,
				quality: "Common",
				type,
			}))
		);
		await Promise.all(
			items.map(async (item) => {
				const { id } = await giveCopy(player, item._id);
				await expect(wear(id)).rejects.toMatchObject({ code: "WRONG_SLOT" });
			})
		);
		expect(await petSlots()).toBe(0);
	});
});

test("the website shows the slot only when pets are out", async () => {
	const { presets } = await getLoadout(player.userId);
	for (const { slots } of presets) {
		expect(slots.some(({ slot }) => slot === PET_SLOT_ID)).toBe(PETS_PUBLIC);
	}
});

test("staff see the slot before that, and every change answers with it", async () => {
	const { id, itemId } = await givePet(player);
	await wear(id);
	const { presets } = await getLoadout(player.userId, { pets: true });
	const shown = presets[0]?.slots.find(({ slot }) => slot === PET_SLOT_ID);
	expect(shown?.item?.itemId).toBe(String(itemId));
	const answer = await getLoadoutSlot(player.userId, 0, PET_SLOT_ID);
	expect(answer.item?.itemId).toBe(String(itemId));
});
