// Chest contents (#125): the list shows exactly the pool the opening draws
// from (no gift cards, no free or retired items), with the upgrade pool and
// its chance, and every opened item is on the list.
import { describe, expect, test } from "bun:test";

import { FOUND_PAINT_CHANCE_PCT } from "@hype/contracts/item-paint";
import {
	UNUSUAL_ROLL_EFFECTS,
	unusualRollEffects,
} from "@hype/contracts/unusual-effect-list";
import { UNUSUAL_TITLE_CHANCE_PCT } from "@hype/contracts/unusual-effects";
import { StoreItemModel } from "@hype/db";
import { chestContents } from "./chest-contents";
import { CHEST_UPGRADE_CHANCE_PCT, chestReel } from "./chest-reel";
import { openChest, rollsNextRarity } from "./chests";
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

	test("a Legendary chest lists each item once and upgrades nothing (#2419)", async () => {
		const chest = await makeItem({
			function: "Chest",
			price: 100,
			quality: "Legendary",
		});
		const prize = await makeItem({ price: 500, quality: "Legendary" });
		const { pools } = await chestContents(String(chest._id));
		expect(pools).toHaveLength(1);
		expect(pools[0]?.kind).toBe("base");
		expect(pools[0]?.chancePct).toBe(100);
		expect(new Set(pools[0]?.items.map((i) => i.itemId))).toEqual(
			new Set([String(chest._id), String(prize._id)])
		);
		expect(pools[0]?.total).toBe(2);

		const owner = currentOwner();
		const [id] = await grantItems(owner, chest._id);
		expect((await chestReel(owner, String(id))).upgradeChancePct).toBe(0);
		expect((await openChest(owner, String(id))).upgraded).toBe(false);
	});

	test("only a chest with a next rarity can roll it", () => {
		const rolls = (fn: string, quality: string | null) =>
			rollsNextRarity({ function: fn, quality });
		for (const quality of ["Common", "Uncommon", "Rare", "Epic", null]) {
			expect(rolls("Chest", quality)).toBe(true);
		}
		expect(rolls("Chest", "Legendary")).toBe(false);
		expect(rolls("Chest_TimeCapsule", "Rare")).toBe(true);
		expect(rolls("Chest_Summer2017", "Rare")).toBe(false);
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

	test("shows the Unusual odds only when an item that can have one can drop (#1449)", async () => {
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
			effects: UNUSUAL_ROLL_EFFECTS.length,
		};
		// In the upgrade pool too.
		const epic = await makeItem({
			price: 10,
			quality: "Epic",
			type: "Building Title",
		});
		expect((await chestContents(String(chest._id))).unusual).toEqual(odds);
		await StoreItemModel.deleteOne({ _id: epic._id });
		const title = await makeItem({
			price: 10,
			quality: "Rare",
			type: "Player Title",
		});
		expect((await chestContents(String(chest._id))).unusual).toEqual(odds);
		// A Gravestone Message alone shows them as well (#1722).
		await StoreItemModel.deleteOne({ _id: title._id });
		const grave = await makeItem({
			price: 10,
			quality: "Rare",
			type: "Gravestone Message",
		});
		expect((await chestContents(String(chest._id))).unusual).toEqual(odds);

		// Emotes and AFK sprites count their hat effects, a custom taunt adds
		// its own (#1727).
		await StoreItemModel.deleteOne({ _id: grave._id });
		const hats = unusualRollEffects("Emote").length;
		await makeItem({ price: 10, quality: "Rare", type: "Emote" });
		await makeItem({ price: 10, quality: "Epic", type: "AFK Sprite" });
		expect((await chestContents(String(chest._id))).unusual).toEqual({
			...odds,
			effects: hats,
		});
		await makeItem({ price: 10, quality: "Rare", type: "Taunt" });
		expect((await chestContents(String(chest._id))).unusual).toEqual({
			...odds,
			effects: hats + unusualRollEffects("Taunt").length,
		});
	});

	test("shows the chance of a painted item only when one can drop (#309)", async () => {
		const chest = await makeItem({
			function: "Chest",
			price: 100,
			quality: "Rare",
		});
		await makeItem({ price: 10, quality: "Rare", type: "Emote" });
		const chance = async () =>
			(await chestContents(String(chest._id))).paintedChancePct;
		expect(await chance()).toBeNull();
		await makeItem({ price: 10, quality: "Epic", type: "Trail" });
		expect(await chance()).toBe(FOUND_PAINT_CHANCE_PCT);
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
