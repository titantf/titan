// Passive items (#308): they work while they are owned, without a loadout
// slot. The `inventory` section lists them for the game, and follows every
// change of the inventory while the player stays on the server.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_passives?replicaSet=rs0 \
//      bun test src/services/game/items/passives.test.ts
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	InventoryItemModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { InventorySectionSchema } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const A = "76561198000004321";
const B = "76561198000000001";
const SPOILER = 142;

let app: App;

beforeAll(async () => {
	app = await setupGameTests();
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

type Oid = mongoose.Types.ObjectId;

const userIdOf = async (steamId: string) =>
	(await ProfileModel.findOne({ steamId }).lean())?.userId as Oid;

const storeItem = (legacyId: number, type: string) =>
	StoreItemModel.create({
		function: "",
		legacyId,
		name: `Item ${legacyId}`,
		price: 0,
		quality: "Rare",
		type,
	});

const give = async (steamId: string, itemId: Oid, wrapped = false) => {
	const userId = await userIdOf(steamId);
	return await InventoryItemModel.create({
		itemId,
		steamId,
		userId,
		...(wrapped ? { wrap: { at: new Date(), by: userId } } : {}),
	});
};

async function inventoryOf(sim: SimServer, steamId: string) {
	const snap = await sim.snapshot(steamId, { sections: ["inventory"] });
	const sections = snap.body?.sections as Record<string, unknown>;
	return InventorySectionSchema.parse(sections.inventory);
}

async function serverWith(...steamIds: string[]) {
	const sim = await createSimServer(app);
	for (const id of steamIds) {
		sim.connect(id);
	}
	await sim.flush();
	return sim;
}

describe("passive items", () => {
	test("every owned Passive item is listed once, other types are not", async () => {
		const sim = await serverWith(A);
		const orb = await storeItem(7001, "Passive");
		const potion = await storeItem(7002, "Consumable");
		await give(A, orb._id);
		await give(A, orb._id);
		await give(A, potion._id);
		const inventory = await inventoryOf(sim, A);
		expect(inventory.passives).toEqual({ "7001": 2 });
		expect(inventory.perks.spoiler).toBe(false);
	});

	test("the Spoiler item works whatever type it has", async () => {
		const sim = await serverWith(A);
		const spoiler = await storeItem(SPOILER, "Miscellaneous");
		await give(A, spoiler._id);
		const inventory = await inventoryOf(sim, A);
		expect(inventory.passives).toEqual({ [SPOILER]: 1 });
		expect(inventory.perks.spoiler).toBe(true);
	});

	test("it follows the item to its new owner, without a new connection", async () => {
		const sim = await serverWith(A, B);
		const spoiler = await storeItem(SPOILER, "Passive");
		const copy = await give(A, spoiler._id);
		expect((await inventoryOf(sim, A)).passives).toEqual({ [SPOILER]: 1 });
		expect((await inventoryOf(sim, B)).passives).toEqual({});

		await InventoryItemModel.updateOne(
			{ _id: copy._id },
			{ $set: { steamId: B, userId: await userIdOf(B) } }
		);
		expect((await inventoryOf(sim, A)).passives).toEqual({});
		expect((await inventoryOf(sim, B)).passives).toEqual({ [SPOILER]: 1 });
	});

	test("it stops with the last copy: listed, sold or in a game", async () => {
		const sim = await serverWith(A);
		const orb = await storeItem(7001, "Passive");
		const first = await give(A, orb._id);
		const second = await give(A, orb._id);
		// A listing, a sale and a game all take the row out of the inventory.
		await InventoryItemModel.deleteOne({ _id: first._id });
		expect((await inventoryOf(sim, A)).passives).toEqual({ "7001": 1 });
		await InventoryItemModel.deleteOne({ _id: second._id });
		expect((await inventoryOf(sim, A)).passives).toEqual({});
	});

	test("a wrapped present does nothing until it is unwrapped", async () => {
		const sim = await serverWith(A);
		const spoiler = await storeItem(SPOILER, "Passive");
		const present = await give(A, spoiler._id, true);
		const before = await inventoryOf(sim, A);
		expect(before.passives).toEqual({});
		expect(before.perks.spoiler).toBe(false);
		expect(before.used).toBe(1);

		await InventoryItemModel.updateOne(
			{ _id: present._id },
			{ $unset: { wrap: 1 } }
		);
		expect((await inventoryOf(sim, A)).passives).toEqual({ [SPOILER]: 1 });
	});

	test("a wrapped present is in no count until it is unwrapped (#4060)", async () => {
		const sim = await serverWith(A);
		const taunt = await storeItem(7003, "Taunt");
		const potion = await storeItem(7004, "Consumable");
		const present = await give(A, taunt._id, true);
		await give(A, potion._id, true);
		await give(A, potion._id);
		const before = await inventoryOf(sim, A);
		expect(before.byType).toEqual({ Consumable: 1 });
		expect(before.consumables).toEqual({ "7004": 1 });
		expect(before.used).toBe(3);

		await InventoryItemModel.updateOne(
			{ _id: present._id },
			{ $unset: { wrap: 1 } }
		);
		expect((await inventoryOf(sim, A)).byType).toEqual({
			Consumable: 1,
			Taunt: 1,
		});
	});
});
