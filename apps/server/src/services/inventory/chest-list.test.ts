// The chest list's kinds and "open N of one kind" (#1077): every kind the
// owner holds comes with its count on any page, and the next chests of one
// kind skip the other kinds ahead of them in the list.
import { describe, expect, test } from "bun:test";

import { PET_EGG_ITEM_TYPE } from "@hype/contracts/pets";
import { InventoryItemModel, mongoose } from "@hype/db";
import { listChests, nextChestIds } from "./chest-list";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { nextEggIds } from "./pets/stock";
import { grantItems } from "./testing";

setupInventoryDatabase();

const makeChest = (name: string) =>
	makeItem({ function: "Chest", name, price: 0, quality: "Rare" });

describe("chest kinds (#1077)", () => {
	test("every kind with its count, whatever the page", async () => {
		const owner = currentOwner();
		const beta = await makeChest("Beta Chest");
		const alpha = await makeChest("Alpha Chest");
		await grantItems(owner, beta._id, 3);
		await grantItems(owner, alpha._id, 2);

		const page = await listChests(owner.userId, { limit: 1, page: 2 });
		expect(page.items).toHaveLength(1);
		expect(page.total).toBe(5);
		expect(page.kinds.map((k) => [k.itemId, k.name, k.count])).toEqual([
			[String(alpha._id), "Alpha Chest", 2],
			[String(beta._id), "Beta Chest", 3],
		]);
	});

	test("the next N of one kind skip the other kinds", async () => {
		const owner = currentOwner();
		const beta = await makeChest("Beta Chest");
		const alpha = await makeChest("Alpha Chest");
		const betas = await grantItems(owner, beta._id, 3);
		const alphas = await grantItems(owner, alpha._id, 2);

		expect(await nextChestIds(owner.userId, 2, 0, String(beta._id))).toEqual(
			betas.slice(0, 2).map(String)
		);
		// A chest of the kind that failed earlier in the run is skipped.
		expect(await nextChestIds(owner.userId, 5, 1, String(beta._id))).toEqual(
			betas.slice(1).map(String)
		);
		// Without a kind, the list order (Alpha first) as before.
		expect(await nextChestIds(owner.userId, 2)).toEqual(alphas.map(String));
		const none = String(new mongoose.Types.ObjectId());
		expect(await nextChestIds(owner.userId, 2, 0, none)).toEqual([]);
	});

	test("favourites are the last to be opened or hatched (#3007)", async () => {
		const owner = currentOwner();
		const chest = await makeChest("Epsilon Chest");
		const egg = await makeItem({
			name: "Epsilon Egg",
			type: PET_EGG_ITEM_TYPE,
		});
		const chests = (await grantItems(owner, chest._id, 3)).map(String);
		const eggs = (await grantItems(owner, egg._id, 3)).map(String);
		await InventoryItemModel.updateMany(
			{ _id: { $in: [...chests.slice(0, 1), ...eggs.slice(0, 1)] } },
			{ $set: { favourite: true } }
		);

		const last = (ids: string[]) => [...ids.slice(1), ...ids.slice(0, 1)];
		expect(await nextChestIds(owner.userId, 2)).toEqual(chests.slice(1));
		expect(await nextChestIds(owner.userId, 5)).toEqual(last(chests));
		expect(await nextEggIds(owner.userId, 2)).toEqual(eggs.slice(1));
		expect(await nextEggIds(owner.userId, 5)).toEqual(last(eggs));
	});

	test("every chest comes with its own level (#1621)", async () => {
		const owner = currentOwner();
		const chest = await makeChest("Delta Chest");
		const [low, high] = await grantItems(owner, chest._id, 2);
		await InventoryItemModel.updateOne({ _id: low }, { $set: { level: 3 } });
		await InventoryItemModel.updateOne({ _id: high }, { $set: { level: 42 } });

		const page = await listChests(owner.userId, { limit: 10, page: 1 });
		expect(page.items.map((row) => row.level)).toEqual([3, 42]);
	});

	test("a wrapped present is neither listed nor opened (#1351)", async () => {
		const owner = currentOwner();
		const chest = await makeChest("Gamma Chest");
		const [present, plain] = await grantItems(owner, chest._id, 2);
		await InventoryItemModel.collection.updateOne(
			{ _id: new mongoose.Types.ObjectId(String(present)) },
			{ $set: { wrap: { at: new Date() } } }
		);

		const page = await listChests(owner.userId, { limit: 10, page: 1 });
		expect(page.items.map((row) => row.id)).toEqual([String(plain)]);
		expect(page.kinds.map((kind) => kind.count)).toEqual([1]);
		expect(await nextChestIds(owner.userId, 5)).toEqual([String(plain)]);
	});
});
