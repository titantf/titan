// Golden Key (#1050): using it leaves one key waiting, a second is refused and
// not spent, and the next chest rolls twice, keeps the better item and uses
// the key up.
import { describe, expect, test } from "bun:test";

import { ITEM_QUALITIES, type ItemQuality } from "@hype/contracts/items";
import { InventoryItemModel, ProfileModel } from "@hype/db";
import { betterDrop, betterRoll, type ChestRoll } from "./better-roll";
import { primaryAction } from "./catalog";
import { openChest } from "./chests";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { grantItems } from "./testing";
import { applyItem } from "./use";

setupInventoryDatabase();

const rank = (quality: string) =>
	ITEM_QUALITIES.indexOf(quality as ItemQuality);

const waiting = async () =>
	Boolean(
		(await ProfileModel.findOne({ userId: currentOwner().userId }).lean())
			?.goldenKeyAt
	);

describe("golden key (#1050)", () => {
	test("better drop: higher rarity first, then higher price", () => {
		const common = { price: 900, quality: "Common" };
		const rare = { price: 100, quality: "Rare" };
		const rareDear = { price: 500, quality: "Rare" };
		expect(betterDrop(common, rare)).toBe(rare);
		expect(betterDrop(rare, common)).toBe(rare);
		expect(betterDrop(rare, rareDear)).toBe(rareDear);
		expect(betterDrop(rareDear, rare)).toBe(rareDear);
	});

	test("better roll: an Unusual title wins at equal rarity, a rarer item still wins (#1449)", () => {
		const dear = { reward: { price: 900, quality: "Rare" } };
		const unusual = { reward: { price: 100, quality: "Rare" }, unusual: 13 };
		const epic = { reward: { price: 100, quality: "Epic" } };
		expect(betterRoll(dear, unusual)).toBe(unusual);
		expect(betterRoll(unusual, dear)).toBe(unusual);
		expect(betterRoll(unusual, epic)).toBe(epic);
		expect(betterRoll(epic, unusual)).toBe(epic);
	});

	test("better roll: at equal rarity a Pet Egg goes before a priced item, not before an Unusual one (#3609)", () => {
		const egg: ChestRoll = {
			egg: true,
			reward: { price: 0, quality: "Rare" },
		};
		const dear: ChestRoll = { reward: { price: 900, quality: "Rare" } };
		const unusual: ChestRoll = {
			reward: { price: 100, quality: "Rare" },
			unusual: 13,
		};
		const epic: ChestRoll = { reward: { price: 100, quality: "Epic" } };
		expect(betterRoll(dear, egg)).toBe(egg);
		expect(betterRoll(egg, dear)).toBe(egg);
		expect(betterRoll(egg, unusual)).toBe(unusual);
		expect(betterRoll(egg, epic)).toBe(epic);
	});

	test("the site can use it; one key waits, a second is refused and kept", async () => {
		expect(
			primaryAction({ function: "Item_GoldenKey", type: "Consumable" })
		).toBe("use");
		const owner = currentOwner();
		const key = await makeItem({
			function: "Item_GoldenKey",
			quality: "Rare",
			type: "Consumable",
		});
		const [a, b] = await grantItems(owner, key._id, 2);
		expect((await applyItem(owner, String(a))).message).toContain(
			"next chest rolls twice"
		);
		expect(await waiting()).toBe(true);
		await expect(applyItem(owner, String(b))).rejects.toMatchObject({
			code: "GOLDEN_KEY_ARMED",
		});
		expect(await InventoryItemModel.countDocuments({ itemId: key._id })).toBe(
			1
		);
	});

	test("the next chest rolls twice, keeps the better item and uses the key", async () => {
		const owner = currentOwner();
		const chest = await makeItem({
			function: "Chest",
			price: 100,
			quality: "Rare",
		});
		await makeItem({ price: 100, quality: "Rare" });
		await makeItem({ price: 900, quality: "Rare" });
		await makeItem({ price: 500, quality: "Epic" });
		const [plain, keyed, after] = await grantItems(owner, chest._id, 3);

		const first = await openChest(owner, String(plain));
		expect(first.goldenKey ?? null).toBeNull();

		await ProfileModel.updateOne(
			{ userId: owner.userId },
			{ goldenKeyAt: new Date() }
		);
		const opened = await openChest(owner, String(keyed));
		const other = opened.goldenKey?.other;
		expect(other).toBeDefined();
		if (other) {
			const kept = rank(opened.item.quality);
			expect(kept).toBeGreaterThanOrEqual(rank(other.quality));
			if (kept === rank(other.quality)) {
				expect(opened.item.price).toBeGreaterThanOrEqual(other.price);
			}
		}
		expect(await waiting()).toBe(false);
		// Each open uses one chest and grants one item: the roll not kept is not granted.
		expect(
			await InventoryItemModel.countDocuments({ userId: owner.userId })
		).toBe(3);

		expect(
			(await openChest(owner, String(after))).goldenKey ?? null
		).toBeNull();
	});
});
