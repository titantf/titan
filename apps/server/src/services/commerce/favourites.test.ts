// Favourite shop items, rarity variants on the item detail and the level a
// shop purchase rolls.
import { describe, expect, test } from "bun:test";

import { MAX_STORE_FAVOURITES } from "@hype/contracts/commerce";
import {
	InventoryItemModel,
	StoreFavouriteModel,
	StoreItemModel,
} from "@hype/db";

import { getItemDetail } from "./catalog";
import {
	addStoreFavourite,
	listStoreFavourites,
	removeStoreFavourite,
} from "./favourites";
import { buyItem } from "./shop";
import { makeItem, makeUser, race, setupTestDb } from "./test-helpers";

setupTestDb("favourites");

describe("store favourites", () => {
	test("star, list newest first, unstar", async () => {
		const userId = await makeUser();
		const a = await makeItem({ name: "Fav A" });
		const b = await makeItem({ name: "Fav B" });
		expect(await addStoreFavourite(userId, a)).toEqual({
			favourite: true,
			itemId: a,
		});
		await addStoreFavourite(userId, b);
		const list = await listStoreFavourites(userId);
		expect(list.itemIds).toEqual([b, a]);
		expect(list.items.map((i) => i.id)).toEqual([b, a]);
		expect(list.max).toBe(MAX_STORE_FAVOURITES);
		expect(await removeStoreFavourite(userId, a)).toEqual({
			favourite: false,
			itemId: a,
		});
		expect((await listStoreFavourites(userId)).itemIds).toEqual([b]);
	});

	test("starring twice or in parallel keeps one row", async () => {
		const userId = await makeUser();
		const item = await makeItem();
		const { failed } = await race(10, () => addStoreFavourite(userId, item));
		expect(failed).toEqual([]);
		await addStoreFavourite(userId, item);
		expect(await StoreFavouriteModel.countDocuments({ userId })).toBe(1);
		// Unstarring twice is fine too.
		await removeStoreFavourite(userId, item);
		await removeStoreFavourite(userId, item);
		expect(await StoreFavouriteModel.countDocuments({ userId })).toBe(0);
	});

	test("only shop items can be starred", async () => {
		const userId = await makeUser();
		const free = await makeItem({ price: 0 });
		const gift = await makeItem({ function: "giftcard" });
		const results = await Promise.allSettled(
			[free, gift].map((ref) => addStoreFavourite(userId, ref))
		);
		for (const r of results) {
			expect(r.status).toBe("rejected");
			expect((r as PromiseRejectedResult).reason).toMatchObject({
				code: "ITEM_NOT_IN_SHOP",
			});
		}
		await expect(
			addStoreFavourite(userId, "aaaaaaaaaaaaaaaaaaaaaaaa")
		).rejects.toMatchObject({ code: "ITEM_NOT_FOUND" });
		expect(await StoreFavouriteModel.countDocuments({ userId })).toBe(0);
	});

	test("an item that leaves the shop stays starred but is not listed", async () => {
		const userId = await makeUser();
		const item = await makeItem();
		await addStoreFavourite(userId, item);
		await StoreItemModel.updateOne({ _id: item }, { $set: { price: 0 } });
		const list = await listStoreFavourites(userId);
		expect(list.itemIds).toEqual([item]);
		expect(list.items).toEqual([]);
		await removeStoreFavourite(userId, item);
		expect((await listStoreFavourites(userId)).itemIds).toEqual([]);
	});

	test("stars are per player", async () => {
		const alice = await makeUser();
		const bob = await makeUser();
		const item = await makeItem();
		await addStoreFavourite(alice, item);
		expect((await listStoreFavourites(bob)).itemIds).toEqual([]);
		await removeStoreFavourite(bob, item);
		expect((await listStoreFavourites(alice)).itemIds).toEqual([item]);
	});

	test("the cap refuses a new star but not a repeat", async () => {
		const userId = await makeUser();
		const items = await Promise.all(
			Array.from({ length: MAX_STORE_FAVOURITES }, () => makeItem())
		);
		await StoreFavouriteModel.insertMany(
			items.map((itemId) => ({ itemId, userId }))
		);
		await expect(
			addStoreFavourite(userId, await makeItem())
		).rejects.toMatchObject({ code: "FAVOURITES_FULL" });
		await addStoreFavourite(userId, items[0] as string);
		expect(await StoreFavouriteModel.countDocuments({ userId })).toBe(
			MAX_STORE_FAVOURITES
		);
	});
});

describe("rarity variants and levels in the shop", () => {
	test("detail lists the family lowest rarity first", async () => {
		const base = await makeItem({ name: "Family Hat", quality: "Common" });
		const epic = await makeItem({
			name: "Family Hat",
			parentId: base,
			quality: "Epic",
		});
		await makeItem({ name: "Family Hat", parentId: base, quality: "Rare" });
		const detail = await getItemDetail(epic);
		expect(detail.parentId).toBe(base);
		expect(detail.variants.map((v) => v.quality)).toEqual([
			"Common",
			"Rare",
			"Epic",
		]);
		expect(detail.variants.find((v) => v.current)?.id).toBe(epic);
		const standalone = await getItemDetail(await makeItem());
		expect(standalone.variants).toEqual([]);
		expect(standalone.parentId).toBeNull();
	});

	test("detail shows the level range and type explanation", async () => {
		const id = await makeItem({ maxLevel: 30, minLevel: 10, type: "Trail" });
		const detail = await getItemDetail(id);
		expect(detail.levelRange).toEqual({ max: 30, min: 10 });
		expect(detail.typeExplanation).toContain("trail");
	});

	test("a purchase rolls the level on the server", async () => {
		const userId = await makeUser({ credits: 5000 });
		const itemId = await makeItem({ maxLevel: 8, minLevel: 4 });
		await buyItem(userId, itemId, crypto.randomUUID());
		const row = await InventoryItemModel.findOne({ userId }).lean();
		expect(row?.level).toBeGreaterThanOrEqual(4);
		expect(row?.level).toBeLessThanOrEqual(8);
	});
});
