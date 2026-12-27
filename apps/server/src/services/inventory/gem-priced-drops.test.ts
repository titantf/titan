// An item sold for gems (#233) is never given for free by chance: no loot
// drop, trading card roll, fragment, chest or supply crate can hold one. Each
// test takes the gem price off again and sees the same item drop, so a pool
// that is empty for another reason does not pass.
import { expect, test } from "bun:test";
import { StoreItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { rollRandomItem, rollTradingCard } from "../game/economy/loot";
import {
	fragmentCardPool,
	pickConsumableAtOrBelow,
} from "../game/store/grants";
import { chestContents } from "./chest-contents";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import type { StaffItemDoc } from "./staff-items/dto";
import { poolRewards } from "./staff-items/facts";
import { openSupplyCrate } from "./supply-crate";
import { isNeverDropped } from "./variants";

setupInventoryDatabase();

const GEMS = { currency: "gems", currencyPrice: 200, price: 0 };

const gemItem = (fields: Record<string, unknown>) =>
	makeItem({ ...fields, ...GEMS });

const takeGemPricesOff = () =>
	StoreItemModel.updateMany({}, { $set: { currencyPrice: 0 } });

/** The names `roll` gave in 20 tries, each once. */
async function namesOf(roll: () => Promise<{ name: string } | null>) {
	const rolled = await Promise.all(Array.from({ length: 20 }, roll));
	return [...new Set(rolled.flatMap((item) => (item ? [item.name] : [])))];
}

test("the rule counts a price in gems, not the currency alone", () => {
	expect(isNeverDropped(GEMS)).toBe(true);
	expect(isNeverDropped({ currency: "gems", currencyPrice: 0 })).toBe(false);
	expect(isNeverDropped({ currency: "gems" })).toBe(false);
	expect(isNeverDropped({ currency: "credits", currencyPrice: 5 })).toBe(false);
});

test("loot drops: no consumable or trading card sold for gems", async () => {
	await gemItem({ name: "Gem bomb", type: "Consumable" });
	await gemItem({ name: "Gem card", type: "Trading Card" });
	const roll = () => withTransaction((session) => rollRandomItem({ session }));
	expect(await namesOf(roll)).toEqual([]);
	await takeGemPricesOff();
	expect((await namesOf(roll)).length).toBeGreaterThan(0);
});

test("trading card rolls: none sold for gems, in a series or not", async () => {
	await gemItem({ legacyId: 3861, name: "Gem card", type: "Trading Card" });
	const roll = (range?: readonly [number, number]) => () =>
		withTransaction((session) => rollTradingCard({ session }, range));
	expect(await namesOf(roll())).toEqual([]);
	expect(await namesOf(roll([3861, 3872]))).toEqual([]);
	await takeGemPricesOff();
	expect(await namesOf(roll())).toEqual(["Gem card"]);
	expect(await namesOf(roll([3861, 3872]))).toEqual(["Gem card"]);
});

test("supply fragments: no consumable or trading card sold for gems", async () => {
	await gemItem({ name: "Gem bomb", type: "Consumable" });
	await gemItem({ name: "Gem card", type: "Trading Card" });
	const cards = () => StoreItemModel.countDocuments(fragmentCardPool("Common"));
	expect(await pickConsumableAtOrBelow("Common")).toBeNull();
	expect(await cards()).toBe(0);
	await takeGemPricesOff();
	expect((await pickConsumableAtOrBelow("Common"))?.name).toBe("Gem bomb");
	expect(await cards()).toBe(1);
});

test("seasonal chests: an item sold for gems leaves the fixed pool", async () => {
	const chest = await makeItem({ function: "Chest_Summer2017", price: 100 });
	await gemItem({ legacyId: 1600, name: "Gem hat" });
	await makeItem({ legacyId: 1601, name: "Free hat" });
	const names = async () =>
		(await chestContents(String(chest._id))).pools
			.flatMap(({ items }) => items.map(({ name }) => name))
			.sort();
	expect(await names()).toEqual(["Free hat"]);
	await takeGemPricesOff();
	expect(await names()).toEqual(["Free hat", "Gem hat"]);
});

test("supply crates: no exclusive sold for gems", async () => {
	for (const [i, quality] of [
		"Uncommon",
		"Rare",
		"Epic",
		"Legendary",
	].entries()) {
		// biome-ignore lint/performance/noAwaitInLoops: setup
		await gemItem({ legacyId: 3379 + i, quality });
	}
	const open = () =>
		withTransaction((session) => openSupplyCrate(currentOwner(), 9, session));
	await expect(open()).rejects.toMatchObject({ code: "CRATE_EMPTY" });
	await takeGemPricesOff();
	expect((await open()).length).toBeGreaterThan(0);
});

test("the staff page names no random pool for it", async () => {
	const item = await gemItem({ type: "Consumable" });
	const doc = item.toObject() as unknown as StaffItemDoc;
	expect(poolRewards(doc)).toEqual([]);
	expect(poolRewards({ ...doc, currencyPrice: 0 }).length).toBeGreaterThan(0);
});
