// Winning over a stray pet from the game (#3610): `items.stray.feed` gives it to
// one player only, once, up to two a day, and a refusal keeps the food.
//
// Run: bun test src/services/game/items/strays.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { ITEM_HOLD_MS } from "@hype/contracts/item-hold";
import { PET_FOOD_ITEM_TYPE } from "@hype/contracts/pets";
import {
	PET_FOODS,
	type PetFoodKey,
	petFoodFunction,
} from "@hype/contracts/pets/care";
import { STRAYS_PER_DAY } from "@hype/contracts/pets/strays";
import {
	GamePlayerStateModel,
	InventoryItemModel,
	mongoose,
	PetStrayModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";

import type { App } from "../../../app";
import { grantItems } from "../../inventory/items";
import { releasePet } from "../../inventory/pets/release";
import { givePet, TEST_GENES, testPet } from "../../inventory/pets/testing";
import { TEST_CAUSE } from "../../inventory/testing";
import { utcDayKey } from "../economy/clock";
import { playerOf } from "../economy/pet.fixtures";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const A = "76561198000004321";
const B = "76561198000000001";
/** The favourite of a Seal: a Common one is always won over with it. */
const FISH: PetFoodKey = "fishcake";
const COMMON = {
	...TEST_GENES,
	strength: { hidden: [0, 0] as [number, number], shown: 0 },
};

let app: App;
let sim: SimServer;
let fish: mongoose.Types.ObjectId;

beforeAll(async () => {
	app = await setupGameTests([
		"FoundEntry",
		"LoadoutSlot",
		"PetStray",
		"StoreItem",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	sim = await createSimServer(app);
	sim.connect(A);
	sim.connect(B);
	await sim.flush();
	// Not new accounts: their items are on hold for 3 days, also from releasing.
	await UserModel.collection.updateMany(
		{},
		{ $set: { createdAt: new Date(Date.now() - 2 * ITEM_HOLD_MS) } }
	);
	const item = await StoreItemModel.create({
		function: petFoodFunction(FISH),
		name: PET_FOODS[FISH].name,
		price: 0,
		quality: "Common",
		type: PET_FOOD_ITEM_TYPE,
	});
	fish = item._id;
});

const giveFish = async (steamId: string, count = 1) =>
	grantItems(await playerOf(steamId), fish, count, undefined, {
		cause: TEST_CAUSE,
	});

const fishOf = async (steamId: string) =>
	InventoryItemModel.countDocuments({
		itemId: fish,
		userId: (await playerOf(steamId)).userId,
	});

const petsOf = async (steamId: string) =>
	InventoryItemModel.find({
		"pet.species": 1,
		userId: (await playerOf(steamId)).userId,
	}).lean();

/** What a pet that is out on the server has. */
const out = () => ({
	endsAt: new Date(Date.now() + 240_000),
	map: "pl_upward",
	outAt: new Date(),
	serverId: new mongoose.Types.ObjectId(sim.serverId),
	state: "out" as const,
});

/** A Common Seal is out on the server; its id. */
async function strayOut(): Promise<string> {
	const row = await PetStrayModel.create({
		...out(),
		kind: "stray",
		pet: testPet({ genes: COMMON, xp: 0 }),
		rarity: "Common",
	});
	return String(row._id);
}

/** The Seal "Rex" that `steamId` released is out on the server; its id. */
async function abandonedOut(steamId: string): Promise<string> {
	const player = await playerOf(steamId);
	const { id } = await givePet(player, { genes: COMMON, name: "Rex" });
	await releasePet(player, id);
	const row = await PetStrayModel.findOneAndUpdate({}, { $set: out() }).lean();
	return String(row?._id);
}

const meal = (steamId: string, stray: string, food: PetFoodKey | "" = FISH) =>
	sim.eventId(sim.emit("items.stray.feed", steamId, { food, stray }).seq);

async function feed(steamId: string, stray: string, food?: PetFoodKey | "") {
	const id = meal(steamId, stray, food);
	return (await sim.flush()).results.get(id);
}

describe("items.stray.feed", () => {
	test("wins the pet over with the best food the player has", async () => {
		await giveFish(A, 2);
		expect(await feed(A, await strayOut(), "")).toMatchObject({
			result: {
				favourite: true,
				food: FISH,
				left: 1,
				ranOff: false,
				won: true,
			},
			status: "applied",
		});
		expect(await petsOf(A)).toHaveLength(1);
		expect((await PetStrayModel.findOne().lean())?.state).toBe("adopted");
	});

	test("two players at once: one has the released pet, one keeps the food", async () => {
		await giveFish(A);
		await giveFish(B);
		const stray = await abandonedOut(A);
		const ids = [meal(A, stray), meal(B, stray)];
		const { results } = await sim.flush();
		const answers = ids.map((id) => results.get(id));
		expect(answers.map((answer) => answer?.status).sort()).toEqual([
			"applied",
			"rejected",
		]);
		expect(
			answers.find((answer) => answer?.status === "rejected")
		).toMatchObject({ code: "STRAY_GONE" });
		const pets = [...(await petsOf(A)), ...(await petsOf(B))];
		expect(pets.map(({ pet }) => pet?.name)).toEqual(["Rex"]);
		expect((await fishOf(A)) + (await fishOf(B))).toBe(1);
	});

	test("sent again after a map change, it is one meal and one pet", async () => {
		await giveFish(A, 2);
		meal(A, await strayOut());
		await sim.flush({ duplicate: true });
		expect(await petsOf(A)).toHaveLength(1);
		expect(await fishOf(A)).toBe(1);
	});

	test("after the time is up it is refused and the food is kept", async () => {
		await giveFish(A);
		const stray = await strayOut();
		await PetStrayModel.updateOne({}, { $set: { endsAt: new Date(0) } });
		expect(await feed(A, stray)).toMatchObject({ code: "STRAY_GONE" });
		expect(await fishOf(A)).toBe(1);
	});

	test("a player without food is told so, and the pet stays", async () => {
		const stray = await strayOut();
		expect(await feed(A, stray, "")).toMatchObject({ code: "NOT_OWNED" });
		expect(await feed(A, stray)).toMatchObject({ code: "NOT_OWNED" });
		expect(await PetStrayModel.findOne().lean()).toMatchObject({
			meals: 0,
			state: "out",
		});
	});

	test("the third pet of a day is refused before the food is used", async () => {
		await giveFish(A);
		const { steamId } = await playerOf(A);
		await GamePlayerStateModel.updateOne(
			{ steamId },
			{
				$set: {
					"accrual.petAdoptDay": utcDayKey(new Date()),
					"accrual.petAdopts": STRAYS_PER_DAY,
				},
			},
			{ upsert: true }
		);
		expect(await feed(A, await strayOut())).toMatchObject({
			code: "DAILY_LIMIT",
		});
		expect(await fishOf(A)).toBe(1);
		expect(await petsOf(A)).toHaveLength(0);
	});
});

describe("items.stray.gone", () => {
	test("a stray is gone, a released pet waits again", async () => {
		const stray = await strayOut();
		sim.emit("items.stray.gone", null, { reason: "timeout", stray });
		await sim.flush();
		expect((await PetStrayModel.findById(stray).lean())?.state).toBe("gone");
		await PetStrayModel.deleteMany({});
		const rex = await abandonedOut(A);
		sim.emit("items.stray.gone", null, { reason: "map_end", stray: rex });
		await sim.flush();
		expect((await PetStrayModel.findById(rex).lean())?.state).toBe("waiting");
	});
});
