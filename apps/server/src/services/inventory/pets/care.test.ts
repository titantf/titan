// Feeding and naming a pet (#1608): what a meal fills, what a refusal keeps,
// which copy is eaten, and which names are taken.
//
// Run: bun test src/services/inventory/pets/care.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import { PET_FOOD_ITEM_TYPE, PET_SLOT_ID } from "@hype/contracts/pets";
import {
	PET_FOODS,
	type PetFoodKey,
	petFoodFunction,
} from "@hype/contracts/pets/care";
import { loadoutLayer } from "@hype/contracts/preset-ids";
import {
	InventoryItemModel,
	mongoose,
	TradeItemModel,
	TradeOfferModel,
} from "@hype/db";

import {
	entriesOf,
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Player,
	setupHistoryDb,
} from "../history-test-helpers";
import { equipItem } from "../loadout";
import { changePreset } from "../presets/edit";
import { feedPet, renamePet } from "./care";
import { gamePets, myPets } from "./list";
import { givePet } from "./testing";

setupHistoryDb();

let player: Player;

beforeEach(async () => {
	player = await makePlayer("keeper");
});

/** `count` copies of a new food item; their inventory ids, oldest first. */
async function giveFood(key: PetFoodKey, count = 1): Promise<string[]> {
	const item = await makeStoreItem({
		function: petFoodFunction(key),
		name: PET_FOODS[key].name,
		type: PET_FOOD_ITEM_TYPE,
	});
	const ids: string[] = [];
	for (let i = 0; i < count; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: the order of the copies matters
		ids.push((await giveCopy(player, item._id)).id);
	}
	return ids;
}

const petRow = async (id: string) =>
	(await InventoryItemModel.findById(id).lean())?.pet;

const owned = async (id: string) =>
	(await InventoryItemModel.exists({ _id: id })) !== null;

const feed = (id: string, food: PetFoodKey, who = player) =>
	feedPet(who, id, food, { via: "applied" });

const wrap = (id: string) =>
	InventoryItemModel.updateOne(
		{ _id: id },
		{ $set: { wrap: { at: new Date(), by: player.userId } } }
	);

describe("feeding", () => {
	test("fills the pet by the food, and the food is gone", async () => {
		const pet = await givePet(player, { food: 40 });
		const [first = "", second = ""] = await giveFood("bread", 2);
		const serial = (await InventoryItemModel.findById(first).lean())?.serial;

		const meal = await feed(pet.id, "bread");
		expect(meal).toMatchObject({
			favourite: false,
			hunger: { after: "fed", before: "hungry" },
			left: 1,
		});
		expect(meal.pet).toMatchObject({ food: 60, hunger: "fed", id: pet.id });
		expect((await petRow(pet.id))?.food).toBe(60);
		expect([await owned(first), await owned(second)]).toEqual([false, true]);
		const last = (await entriesOf(serial ?? 0)).at(-1);
		expect(last).toMatchObject({
			event: "used",
			refId: pet.id,
			via: "applied",
		});
	});

	test("the favourite of its species fills half as much again", async () => {
		const pet = await givePet(player, { food: 10 });
		await giveFood("fishcake");
		const meal = await feed(pet.id, "fishcake");
		expect(meal).toMatchObject({ favourite: true, left: 0 });
		expect((await petRow(pet.id))?.food).toBe(62.5);
	});

	test("never above full, and a full pet keeps the food", async () => {
		const pet = await givePet(player, { food: 80 });
		const ids = await giveFood("robo_sandvich", 2);
		expect((await feed(pet.id, "robo_sandvich")).pet.food).toBe(100);
		await expect(feed(pet.id, "robo_sandvich")).rejects.toMatchObject({
			code: "PET_FULL",
		});
		expect(await owned(ids[1] ?? "")).toBe(true);
		expect((await petRow(pet.id))?.food).toBe(100);
	});

	test("one food asked twice at once fills once", async () => {
		const pet = await givePet(player, { food: 0 });
		await giveFood("banana");
		const tries = await Promise.allSettled([
			feed(pet.id, "banana"),
			feed(pet.id, "banana"),
		]);
		expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
		expect((await petRow(pet.id))?.food).toBe(25);
	});

	test("a food they do not have, or only wrapped, is NOT_OWNED", async () => {
		const pet = await givePet(player, { food: 10 });
		const [id = ""] = await giveFood("steak");
		await expect(feed(pet.id, "bread")).rejects.toMatchObject({
			code: "NOT_OWNED",
		});
		await wrap(id);
		await expect(feed(pet.id, "steak")).rejects.toMatchObject({
			code: "NOT_OWNED",
		});
		expect(await owned(id)).toBe(true);
		expect((await petRow(pet.id))?.food).toBe(10);
	});

	test("the pet of another player, and a wrapped one, is not found", async () => {
		const pet = await givePet(player, { food: 10 });
		const [id = ""] = await giveFood("bread");
		const other = await makePlayer("other");
		await expect(feed(pet.id, "bread", other)).rejects.toMatchObject({
			code: "ITEM_NOT_FOUND",
		});
		await wrap(pet.id);
		await expect(feed(pet.id, "bread")).rejects.toMatchObject({
			code: "ITEM_NOT_FOUND",
		});
		expect(await owned(id)).toBe(true);
	});

	test("a food marked with a heart is eaten last", async () => {
		const pet = await givePet(player, { food: 0 });
		const [hearted = "", plain = ""] = await giveFood("bread", 2);
		await InventoryItemModel.updateOne(
			{ _id: hearted },
			{ $set: { favourite: true } }
		);
		await feed(pet.id, "bread");
		expect([await owned(hearted), await owned(plain)]).toEqual([true, false]);
		await feed(pet.id, "bread");
		expect(await owned(hearted)).toBe(false);
	});

	test("a food offered in a trade is eaten after the others, before a heart", async () => {
		const pet = await givePet(player, { food: 0 });
		const [hearted = "", offered = "", plain = ""] = await giveFood("bread", 3);
		await InventoryItemModel.updateOne(
			{ _id: hearted },
			{ $set: { favourite: true } }
		);
		const trade = await TradeOfferModel.create({
			partnerId: new mongoose.Types.ObjectId(),
			partnerSteamId: "76561197960265730",
			senderId: player.userId,
			senderSteamId: player.steamId,
			status: "pending",
		});
		await TradeItemModel.create({
			inventoryItemId: offered,
			itemId: (await InventoryItemModel.findById(offered).lean())?.itemId,
			ownerId: player.userId,
			tradeId: trade._id,
		});
		const left = async () => [
			await owned(hearted),
			await owned(offered),
			await owned(plain),
		];
		await feed(pet.id, "bread");
		expect(await left()).toEqual([true, true, false]);
		await feed(pet.id, "bread");
		expect(await left()).toEqual([true, false, false]);
	});
});

describe("naming", () => {
	test("keeps the name with single spaces, and takes it off again", async () => {
		const pet = await givePet(player);
		expect((await renamePet(player, pet.id, "  Sir   Barks ")).name).toBe(
			"Sir Barks"
		);
		expect((await petRow(pet.id))?.name).toBe("Sir Barks");
		expect((await renamePet(player, pet.id, "")).name).toBe("");
		expect((await petRow(pet.id))?.name).toBe("");
	});

	test("refuses what does not fit, and words the site refuses elsewhere", async () => {
		const pet = await givePet(player, { name: "Rex" });
		for (const [name, code] of [
			["a".repeat(33), "INVALID_NAME"],
			["Rex\u0007", "INVALID_NAME"],
			['Rex "the" dog', "INVALID_NAME"],
			["kys dog", "NAME_NOT_ALLOWED"],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one name after the other
			await expect(renamePet(player, pet.id, name)).rejects.toMatchObject({
				code,
			});
		}
		expect((await petRow(pet.id))?.name).toBe("Rex");
	});

	test("only the owner names a pet", async () => {
		const pet = await givePet(player, { name: "Rex" });
		const other = await makePlayer("other");
		await expect(renamePet(other, pet.id, "Mine")).rejects.toMatchObject({
			code: "ITEM_NOT_FOUND",
		});
		expect((await petRow(pet.id))?.name).toBe("Rex");
	});
});

describe("the lists", () => {
	test("show what can be fed and hatched, without wrapped presents", async () => {
		const low = await givePet(player, { xp: 60 });
		const high = await givePet(player, { xp: 600 });
		const wrapped = await givePet(player);
		await wrap(wrapped.id);
		await giveFood("bread", 2);
		// A second item with the same food counts with the first.
		await giveFood("bread");
		await giveFood("banana");

		const site = await myPets(player.userId, 1);
		expect(site.pets.map((pet) => pet.id)).toEqual([high.id, low.id]);
		expect(site).toMatchObject({ eggs: [], pages: 1, total: 2, worn: null });
		expect(site.foods.map((food) => [food.key, food.count])).toEqual([
			["banana", 1],
			["bread", 3],
		]);

		const game = await gamePets(player.userId, 0);
		expect(game.pets.map((pet) => [pet.copy, pet.level])).toEqual([
			[high.id, 5],
			[low.id, 2],
		]);
		expect(game.foods).toEqual([
			{ count: 1, key: "banana", name: "Second Banana" },
			{ count: 3, key: "bread", name: "Bread" },
		]);
	});

	test("in game start with the pets that walk, also the one of a class", async () => {
		const medics = await givePet(player, { xp: 0 });
		const shared = await givePet(player, { xp: 60 });
		const high = await givePet(player, { xp: 600 });
		await equipItem(player, shared.id, 0, PET_SLOT_ID);
		await equipItem(player, medics.id, loadoutLayer(0, 5), PET_SLOT_ID);
		const listed = async () =>
			(await gamePets(player.userId, 0)).pets.map((pet) => [
				pet.copy,
				pet.equipped,
			]);

		// On the site each of them is worn in a loadout, also that one.
		const { pets } = await myPets(player.userId, 1);
		expect(
			pets.map(({ equipped, id, inLoadout }) => [id, equipped, inLoadout])
		).toEqual([
			[high.id, false, false],
			[shared.id, true, true],
			[medics.id, false, true],
		]);

		// The pick of a class counts only while each class has its own.
		expect(await listed()).toEqual([
			[shared.id, true],
			[high.id, false],
			[medics.id, false],
		]);

		await changePreset(player, 0, { perClass: true });
		expect(await listed()).toEqual([
			[shared.id, true],
			[medics.id, false],
			[high.id, false],
		]);
	});
});
