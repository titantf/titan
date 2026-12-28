// Pet Eggs from chests (#3609): the odds page and the opening follow one rule,
// everything adds up to 100%, and a chest made before the eggs came keeps the
// odds it was given with.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	CHEST_EGG_PCT,
	CHEST_EGG_WEIGHTS,
} from "@hype/contracts/pets/chest-eggs";
import {
	PET_EGG_KEYS,
	PET_EGG_RARITY,
	petEggFunction,
	petEggName,
	petEggOf,
} from "@hype/contracts/pets/eggs";
import {
	InventoryItemModel,
	ItemHistoryModel,
	ProfileModel,
	RandomWeaponSettingsModel,
	StoreItemModel,
} from "@hype/db";
import { loadItemSources } from "../item-catalog/sources";
import { CATALOG_FIELDS, type CatalogDoc } from "../item-catalog/view";
import { chestContents } from "./chest-contents";
import { chestEggs, setChestEggsForTests } from "./chest-eggs";
import { openChest } from "./chests";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { setRandomWeaponsForTests } from "./random-weapons/settings";
import { grantItems } from "./testing";

setupInventoryDatabase();

const PAST = new Date("2020-01-01T00:00:00Z");
/** A test chest gives an egg each time. */
const ALWAYS = { chancePct: 100, from: PAST };

beforeEach(async () => {
	setChestEggsForTests({ from: PAST });
	await RandomWeaponSettingsModel.deleteMany({});
});

afterEach(() => {
	setChestEggsForTests(null);
	setRandomWeaponsForTests(false);
});

const makeEggs = () =>
	Promise.all(
		PET_EGG_KEYS.map((key) =>
			makeItem({
				function: petEggFunction(key),
				name: petEggName(key),
				price: 0,
				quality: PET_EGG_RARITY[key],
				type: "Pet Egg",
			})
		)
	);

/** A Rare chest with one Rare and one Epic item to win. */
async function makeChest() {
	await makeItem({ price: 500, quality: "Rare" });
	await makeItem({ price: 500, quality: "Epic" });
	return await makeItem({ function: "Chest", price: 0, quality: "Rare" });
}

async function shownTotal(chestId: unknown) {
	const contents = await chestContents(String(chestId));
	const pools = contents.pools.reduce((sum, pool) => sum + pool.chancePct, 0);
	return (
		pools +
		(contents.eggs?.chancePct ?? 0) +
		(contents.randomWeapon?.chancePct ?? 0)
	);
}

describe("which chests have eggs", () => {
	test("the five plain ones, and no other container", () => {
		const now = new Date();
		for (const quality of ["Common", "Uncommon", "Rare", "Epic", "Legendary"]) {
			expect(chestEggs({ function: "Chest", quality }, now)?.chancePct).toBe(
				CHEST_EGG_PCT
			);
		}
		for (const fn of [
			"Chest_Summer2017",
			"Chest_TimeCapsule",
			"Item_StackOfChests",
			null,
		]) {
			expect(chestEggs({ function: fn, quality: "Rare" }, now)).toBeNull();
		}
	});

	test("one made before the day gives none", () => {
		const from = new Date("2026-12-29T00:00:00Z");
		setChestEggsForTests({ from });
		const chest = { function: "Chest", quality: "Rare" };
		expect(chestEggs(chest, new Date(from.getTime() - 1))).toBeNull();
		expect(chestEggs(chest, from)).not.toBeNull();
	});
});

describe("the odds page", () => {
	test("shows each egg, and everything adds up to 100", async () => {
		await makeEggs();
		const chest = await makeChest();
		const { eggs, pools } = await chestContents(String(chest._id));
		expect(eggs?.chancePct).toBeCloseTo(CHEST_EGG_PCT, 9);
		expect(eggs?.since).toBe(PAST.toISOString());
		expect(eggs?.eggs.map(({ item }) => item.name)).toEqual(
			PET_EGG_KEYS.map(petEggName)
		);
		expect(eggs?.eggs[0]?.chancePct).toBeCloseTo(
			(CHEST_EGG_PCT * CHEST_EGG_WEIGHTS.Rare.common) / 1000,
			9
		);
		expect(pools[0]?.chancePct).toBeCloseTo(97 * 0.995, 6);
		expect(await shownTotal(chest._id)).toBeCloseTo(100, 6);

		setRandomWeaponsForTests(true);
		expect(await shownTotal(chest._id)).toBeCloseTo(100, 6);
	});

	test("a missing egg leaves its chance to the items", async () => {
		const [common] = await makeEggs();
		await StoreItemModel.updateOne(
			{ _id: common?._id },
			{ retiredAt: new Date() }
		);
		const chest = await makeChest();
		const { eggs } = await chestContents(String(chest._id));
		expect(eggs?.eggs).toHaveLength(PET_EGG_KEYS.length - 1);
		expect(await shownTotal(chest._id)).toBeCloseTo(100, 6);
	});

	test("before the day, and for a themed chest, there is none", async () => {
		await makeEggs();
		const chest = await makeChest();
		const themed = await makeItem({ function: "Chest_Summer2017", price: 100 });
		await makeItem({ legacyId: 1600, price: 0 });
		expect((await chestContents(String(themed._id))).eggs).toBeNull();
		setChestEggsForTests({ from: new Date(Date.now() + 86_400_000) });
		const contents = await chestContents(String(chest._id));
		expect(contents.eggs).toBeNull();
		expect(contents.pools[0]?.chancePct).toBeCloseTo(97, 6);
	});

	test("the egg's own page names the chests with its chance", async () => {
		const [common] = await makeEggs();
		await makeChest();
		const docs = await StoreItemModel.find({}, CATALOG_FIELDS).lean<
			CatalogDoc[]
		>();
		const { ways } = await loadItemSources(docs, new Date());
		const way = ways
			.get(String(common?._id))
			?.find(({ source }) => source === "chest");
		expect(way?.detail).toBe("Only from chests made since 1 Jan 2020");
		expect(way?.chance).toBeCloseTo(
			(CHEST_EGG_PCT * CHEST_EGG_WEIGHTS.Rare.common) / 1000,
			9
		);
	});
});

describe("opening", () => {
	const open = async () => {
		const owner = currentOwner();
		const chest = await makeChest();
		const [id] = await grantItems(owner, chest._id);
		return {
			copy: await InventoryItemModel.findById(id).lean(),
			openIt: () => openChest(owner, String(id)),
			owner,
		};
	};

	test("gives one egg to hatch, never a pet, and uses the chest up", async () => {
		setChestEggsForTests(ALWAYS);
		await makeEggs();
		const { openIt, owner } = await open();
		const { item, upgraded } = await openIt();
		expect(petEggOf(item.function)).not.toBeNull();
		expect(upgraded).toBe(false);
		const copies = await InventoryItemModel.find({
			userId: owner.userId,
		}).lean();
		expect(copies.map((copy) => String(copy.itemId))).toEqual([item.itemId]);
	});

	test("a chest made before the day keeps its old odds", async () => {
		setChestEggsForTests(ALWAYS);
		await makeEggs();
		const { copy, openIt } = await open();
		const made = await ItemHistoryModel.findOne({
			seq: 0,
			serial: copy?.serial,
		}).lean();
		// The eggs came one millisecond after this chest was made.
		const from = new Date((made?.at.getTime() ?? 0) + 1);
		setChestEggsForTests({ ...ALWAYS, from });
		expect(from.getTime()).toBeLessThanOrEqual(Date.now());
		expect(petEggOf((await openIt()).item.function)).toBeNull();
	});

	test("without the egg in the catalogue it gives an item", async () => {
		setChestEggsForTests(ALWAYS);
		const { openIt } = await open();
		expect(["Epic", "Rare"]).toContain((await openIt()).item.quality);
	});

	test("both rolls of a Golden Key can be eggs", async () => {
		setChestEggsForTests(ALWAYS);
		await makeEggs();
		const { openIt, owner } = await open();
		await ProfileModel.updateOne(
			{ userId: owner.userId },
			{ goldenKeyAt: new Date() }
		);
		const { goldenKey, item } = await openIt();
		expect(petEggOf(item.function)).not.toBeNull();
		expect(petEggOf(goldenKey?.other.function)).not.toBeNull();
	});
});
