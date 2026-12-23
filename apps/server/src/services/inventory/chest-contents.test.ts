// Chest contents (#125): the list shows exactly the pool the opening draws
// from (no gift cards, no free or retired items), with the upgrade pool and
// its chance, and every opened item is on the list.
import { describe, expect, test } from "bun:test";

import { UNUSUAL_EFFECTS } from "@hype/contracts/unusual-effect-list";
import { UNUSUAL_TITLE_CHANCE_PCT } from "@hype/contracts/unusual-effects";
import { StoreItemModel } from "@hype/db";
import { chestContents } from "./chest-contents";
import { CHEST_UPGRADE_CHANCE_PCT } from "./chest-reel";
import { openChest } from "./chests";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { grantItems } from "./testing";

setupInventoryDatabase();

describe("chest contents (#125)", () => {
	test("lists the same pool the opening draws from", async () => {
		const chest = await makeItem({
			function: "Chest",
			price: 100,
			quality: "Rare",
		});
		const rareA = await makeItem({
			name: "B rare",
			price: 500,
			quality: "Rare",
		});
		const rareB = await makeItem({
			name: "A rare",
			price: 500,
			quality: "Rare",
		});
		const epic = await makeItem({ price: 500, quality: "Epic" });
		const gift = await makeItem({
			function: "Item_Gift10",
			price: 500,
			quality: "Rare",
		});
		const free = await makeItem({ price: 0, quality: "Rare" });
		const retired = await makeItem({
			price: 500,
			quality: "Rare",
			retiredAt: new Date(),
		});

		const contents = await chestContents(String(chest._id));
		expect(contents.chest.itemId).toBe(String(chest._id));
		const [base, upgrade] = contents.pools;
		expect(base?.kind).toBe("base");
		expect(base?.chancePct).toBe(100 - CHEST_UPGRADE_CHANCE_PCT);
		const baseIds = base?.items.map((i) => i.itemId) ?? [];
		// The chest itself is a priced Rare item, so it is in its own pool.
		expect(new Set(baseIds)).toEqual(
			new Set([String(chest._id), String(rareA._id), String(rareB._id)])
		);
		expect(base?.total).toBe(3);
		for (const left of [gift, free, retired, epic]) {
			expect(baseIds).not.toContain(String(left._id));
		}
		expect(upgrade?.kind).toBe("upgrade");
		expect(upgrade?.chancePct).toBe(CHEST_UPGRADE_CHANCE_PCT);
		expect(upgrade?.items.map((i) => i.itemId)).toEqual([String(epic._id)]);

		const listed = new Set([
			...baseIds,
			...(upgrade?.items.map((i) => i.itemId) ?? []),
		]);
		const owner = currentOwner();
		const ids = await grantItems(owner, chest._id, 6);
		for (const id of ids) {
			// biome-ignore lint/performance/noAwaitInLoops: each open is its own transaction
			const result = await openChest(owner, String(id));
			expect(listed.has(result.item.itemId)).toBe(true);
		}
	});

	test("a seasonal chest lists its fixed pool, rarest first", async () => {
		const chest = await makeItem({ function: "Chest_Summer2017", price: 100 });
		await makeItem({ legacyId: 1600, name: "Z", price: 0, quality: "Common" });
		await makeItem({ legacyId: 1601, name: "Y", price: 0, quality: "Epic" });
		await makeItem({ legacyId: 1, name: "Outside", price: 10 });
		const { pools } = await chestContents(String(chest._id));
		expect(pools).toHaveLength(1);
		expect(pools[0]?.chancePct).toBe(100);
		expect(pools[0]?.items.map((i) => i.name)).toEqual(["Y", "Z"]);
	});

	test("shows the Unusual odds only when a title can drop (#1449)", async () => {
		const chest = await makeItem({
			function: "Chest",
			price: 100,
			quality: "Rare",
		});
		// A HUD title is another kind of item.
		await makeItem({ price: 10, quality: "Rare", type: "Hud Title" });
		expect((await chestContents(String(chest._id))).unusual).toBeNull();

		const odds = {
			chancePct: UNUSUAL_TITLE_CHANCE_PCT,
			effects: UNUSUAL_EFFECTS.length,
		};
		// In the upgrade pool too.
		const epic = await makeItem({
			price: 10,
			quality: "Epic",
			type: "Building Title",
		});
		expect((await chestContents(String(chest._id))).unusual).toEqual(odds);
		await StoreItemModel.deleteOne({ _id: epic._id });
		await makeItem({ price: 10, quality: "Rare", type: "Player Title" });
		expect((await chestContents(String(chest._id))).unusual).toEqual(odds);
	});

	test("not a chest, or no such item", async () => {
		const hat = await makeItem({ function: "", price: 10 });
		await expect(chestContents(String(hat._id))).rejects.toMatchObject({
			code: "NOT_A_CHEST",
		});
		await StoreItemModel.deleteOne({ _id: hat._id });
		await expect(chestContents(String(hat._id))).rejects.toMatchObject({
			code: "ITEM_NOT_FOUND",
		});
	});
});
