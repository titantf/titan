// The shop front page's New and Popular shelves (#1423): counted from real
// items and purchases.
import { describe, expect, test } from "bun:test";

import {
	mongoose,
	ProfileModel,
	ShopPurchaseModel,
	StoreItemChangeModel,
	WorkshopSubmissionModel,
} from "@hype/db";
import { objectIdHexAt } from "@hype/db/testing";

import { loadShopFront } from "./shop-front";
import { mixNewest } from "./shop-front-pick";
import { makeItem, setupTestDb } from "./test-helpers";

setupTestDb("shop-front");

const { ObjectId } = mongoose.Types;
const DAY_MS = 86_400_000;

/** One purchase of `itemId` by a new player, `daysAgo` days ago. */
function bought(itemId: string, daysAgo = 0) {
	const at = new Date(Date.now() - daysAgo * DAY_MS);
	return ShopPurchaseModel.create({
		// Unique per purchase, also for two in the same second.
		_id: new ObjectId(objectIdHexAt(at)),
		createdAt: at,
		currency: "credits",
		items: [{ itemId, price: 500 }],
		kind: "item",
		requestId: String(new ObjectId()),
		total: 500,
		userId: new ObjectId(),
	});
}

describe("mixNewest", () => {
	test("one per type in the first row, two per type on the shelf", () => {
		const items = ["a", "a", "a", "b", "b"].map((type, id) => ({ id, type }));
		expect(mixNewest(items, 10).map((item) => item.id)).toEqual([0, 3, 1, 4]);
		expect(mixNewest(items, 2).map((item) => item.id)).toEqual([0, 3]);
	});
});

describe("the shop front", () => {
	test("Popular needs three items, then most buyers come first", async () => {
		const [first, second, third, old] = await Promise.all([
			makeItem({ name: "First" }),
			makeItem({ name: "Second" }),
			makeItem({ name: "Third" }),
			makeItem({ name: "Old" }),
		]);
		await Promise.all([bought(first), bought(first), bought(second)]);
		await Promise.all([bought(old, 8), bought(old, 9), bought(old, 10)]);
		expect((await loadShopFront()).popular).toEqual([]);

		await Promise.all([bought(first), bought(second), bought(third)]);
		const { popular } = await loadShopFront();
		expect(popular.map((item) => item.id)).toEqual([first, second, third]);
	});

	test("the New shelf names the creator without colour codes", async () => {
		const id = await makeItem({ name: "By a player", type: "Name Tag" });
		const submissionId = new ObjectId();
		const userId = new ObjectId();
		await Promise.all([
			ProfileModel.collection.insertOne({
				name: "<#ef8141>Pumpkin",
				steamId: "76561198000004123",
				userId,
			}),
			WorkshopSubmissionModel.collection.insertOne({
				_id: submissionId,
				author: true,
				userId,
			}),
			StoreItemChangeModel.collection.insertOne({
				itemId: new ObjectId(id),
				submissionId,
			}),
		]);
		const { newItems } = await loadShopFront();
		expect(newItems.find((item) => item.id === id)?.creator).toBe("Pumpkin");
	});

	test("no deals today means no deals shelf", async () => {
		const front = await loadShopFront();
		expect(front.deals).toBeNull();
		expect(front.newItems.length).toBeGreaterThan(0);
	});
});
