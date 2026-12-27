// Weapons with random stats from chests (#1838): the odds page and the opening
// follow one rule, themed chests have none, and an opened weapon is a normal
// kept weapon with its stats saved on the copy.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { RANDOM_WEAPON_DEFAULTS } from "@hype/contracts/random-weapons";
import {
	InventoryItemModel,
	RANDOM_WEAPON_SETTINGS_KEY,
	RandomWeaponSettingsModel,
	StoreItemModel,
} from "@hype/db";
import { KEPT_WEAPON_ITEM_TYPE } from "@hype/game-contract";

import { chestContents } from "../chest-contents";
import { openChest } from "../chests";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "../inventory.fixtures";
import { grantItems } from "../testing";
import { chestWeaponOdds, chestWeapons, poolShare } from "./chest";
import { setRandomWeaponsForTests } from "./settings";

setupInventoryDatabase();

beforeEach(async () => {
	setRandomWeaponsForTests(true);
	await RandomWeaponSettingsModel.deleteMany({});
});

afterEach(() => {
	setRandomWeaponsForTests(false);
});

const saveSettings = (settings: Record<string, unknown>) =>
	RandomWeaponSettingsModel.create({
		key: RANDOM_WEAPON_SETTINGS_KEY,
		settings,
	});

/** A Rare chest with one Rare and one Epic item to win. */
async function makeChest() {
	await makeItem({ price: 500, quality: "Rare" });
	await makeItem({ price: 500, quality: "Epic" });
	return await makeItem({ function: "Chest", price: 0, quality: "Rare" });
}

describe("which chests have them", () => {
	test("plain chests 8%, better tiers in better chests", () => {
		const exotic = ["Common", "Uncommon", "Rare", "Epic", "Legendary"].map(
			(quality) => {
				const odds = chestWeapons(
					{ function: "Chest", quality },
					RANDOM_WEAPON_DEFAULTS
				);
				expect(odds?.chancePct).toBe(8);
				return odds?.tiers.exotic ?? 0;
			}
		);
		expect(exotic).toEqual([...exotic].sort((a, b) => a - b));
		expect(new Set(exotic).size).toBe(5);
	});

	test("themed chests and other items have none", () => {
		for (const fn of ["Chest_Summer2017", "Item_StackOfChests", null]) {
			const chest = { function: fn, quality: "Rare" };
			expect(chestWeapons(chest, RANDOM_WEAPON_DEFAULTS)).toBeNull();
			expect(chestWeaponOdds(chest, RANDOM_WEAPON_DEFAULTS)).toBeNull();
			expect(poolShare(chest, RANDOM_WEAPON_DEFAULTS)).toBe(1);
		}
	});

	test("switched off, a chest has none", () => {
		const chest = { function: "Chest", quality: "Rare" };
		const off = { ...RANDOM_WEAPON_DEFAULTS, enabled: false };
		expect(chestWeapons(chest, off)).toBeNull();
	});
});

describe("the odds page", () => {
	test("adds up to 100, and the items keep their share between each other", async () => {
		const chest = await makeChest();
		const contents = await chestContents(String(chest._id));
		const [base, upgrade] = contents.pools;
		expect(base?.chancePct).toBeCloseTo(97 * 0.92, 6);
		expect(upgrade?.chancePct).toBeCloseTo(3 * 0.92, 6);
		expect(contents.randomWeapon).toMatchObject({
			badChancePct: 50,
			chancePct: 8,
		});
		const tiers = contents.randomWeapon?.tiers ?? [];
		expect(tiers.reduce((sum, tier) => sum + tier.chancePct, 0)).toBeCloseTo(
			100,
			6
		);
		expect(contents.randomWeapon?.stats.length).toBeGreaterThan(20);
		expect(contents.randomWeapon?.robots).toContain("Giant Soldier");
	});

	test("a themed chest is as it was", async () => {
		const chest = await makeItem({ function: "Chest_Summer2017", price: 100 });
		await makeItem({ legacyId: 1600, price: 0 });
		const contents = await chestContents(String(chest._id));
		expect(contents.randomWeapon).toBeNull();
		expect(contents.pools[0]?.chancePct).toBe(100);
	});
});

describe("opening", () => {
	test("gives a kept weapon with its stats, once", async () => {
		await saveSettings({ chests: { chancePct: 100 } });
		const owner = currentOwner();
		const chest = await makeChest();
		const [id] = await grantItems(owner, chest._id);
		const result = await openChest(owner, String(id));

		const copies = await InventoryItemModel.find({
			userId: owner.userId,
		}).lean();
		expect(copies).toHaveLength(1);
		const weapon = copies[0]?.weapon;
		expect(weapon?.source).toBe("chest");
		expect(weapon?.rolls?.length).toBeGreaterThan(0);
		expect(weapon?.attrs).toHaveLength(weapon?.rolls?.length ?? 0);
		expect(result.item.name).toBe(weapon?.title ?? "");
		const def = await StoreItemModel.findById(copies[0]?.itemId).lean();
		expect(def).toMatchObject({
			isMarketable: true,
			isTradable: true,
			quality: weapon?.rarity,
			type: KEPT_WEAPON_ITEM_TYPE,
		});

		// The chest is used up: asking again gives nothing more.
		await expect(openChest(owner, String(id))).rejects.toThrow();
		expect(
			await InventoryItemModel.countDocuments({ userId: owner.userId })
		).toBe(1);
	});

	test("a chance of 0 gives only items", async () => {
		await saveSettings({ chests: { chancePct: 0 } });
		const owner = currentOwner();
		const chest = await makeChest();
		const [id] = await grantItems(owner, chest._id);
		await openChest(owner, String(id));
		expect(
			await StoreItemModel.countDocuments({ type: KEPT_WEAPON_ITEM_TYPE })
		).toBe(0);
	});
});
