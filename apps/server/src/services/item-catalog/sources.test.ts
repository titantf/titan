// Every way to get an item, read from the site's own tables (#1622): battle
// pass tiers, chest pools, the Supply Store, and the staff list of items no
// source gives.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	CHEMISTRY_RULES,
	CHEMISTRY_SET_TYPE,
} from "@hype/contracts/chemistry-rules";
import { PETS_PUBLIC } from "@hype/contracts/pets";
import {
	BattlepassRewardModel,
	CampaignModel,
	ItemHistoryModel,
	mongoose,
	StoreItemModel,
	SupplyOfferModel,
	SupplyOrderModel,
} from "@hype/db";

import { CHEST_UPGRADE_CHANCE_PCT } from "../inventory/chest-reel";
import {
	makeItem,
	setupInventoryDatabase,
} from "../inventory/inventory.fixtures";
import { clearCache } from "../stats/cache";
import {
	catalogDetail,
	catalogHowToGet,
	listCatalogItems,
	noSourceItemIds,
} from "./index";
import { loadItemSources } from "./sources";
import { CATALOG_FIELDS, type CatalogDoc } from "./view";
import { statusOf } from "./ways";

const DAY_MS = 86_400_000;
const NOW = new Date();
const inDays = (days: number) => new Date(NOW.getTime() + days * DAY_MS);

setupInventoryDatabase();

beforeEach(async () => {
	await Promise.all([
		BattlepassRewardModel.deleteMany({}),
		CampaignModel.deleteMany({}),
		SupplyOfferModel.deleteMany({}),
		SupplyOrderModel.deleteMany({}),
	]);
	clearCache("items:catalog:");
});

async function waysOf(item: { _id: unknown }) {
	const docs = await StoreItemModel.find({}, CATALOG_FIELDS).lean<
		CatalogDoc[]
	>();
	const { ways } = await loadItemSources(docs, NOW);
	return ways.get(String(item._id)) ?? [];
}

/** A battle pass with `itemId` on tier 12. */
async function makePass(
	itemId: mongoose.Types.ObjectId,
	pass: { endsAt: Date; name: string; slug: string; startsAt: Date }
) {
	const { _id } = await CampaignModel.create(pass);
	await BattlepassRewardModel.create({ campaignId: _id, itemId, level: 12 });
}

/** The first line of a copy's history: a drop, a moment ago. */
const wasDropped = (itemId: mongoose.Types.ObjectId, serial: number) =>
	ItemHistoryModel.create({
		at: new Date(),
		event: "created",
		itemId,
		location: "inventory",
		origin: "drop",
		seq: 0,
		serial,
	});

const OLD_PASS = {
	endsAt: inDays(-300),
	name: "Killing Camp",
	slug: "killing-camp",
	startsAt: inDays(-400),
};

describe("battle pass items", () => {
	test("the pass being played gives its tier now", async () => {
		const item = await makeItem({ price: 0 });
		await makePass(item._id, { ...OLD_PASS, endsAt: inDays(5) });
		expect(await waysOf(item)).toMatchObject([
			{
				href: "/battlepass/killing-camp",
				label: "Tier 12 of the Killing Camp Battle Pass",
				source: "battlePass",
				state: "now",
			},
		]);
	});

	test("a pass that is over tells what the item was", async () => {
		const item = await makeItem({ price: 0 });
		await makePass(item._id, OLD_PASS);
		const ways = await waysOf(item);
		expect(ways.map((way) => way.label)).toEqual([
			"Was tier 12 of the Killing Camp Battle Pass",
		]);
		expect(statusOf(ways)).toBe("gone");
		expect(await catalogHowToGet(String(item._id))).toMatchObject({
			more: 0,
			status: "gone",
			way: { source: "battlePass", state: "past" },
		});
	});
});

test("a chest names itself and the chance of each item", async () => {
	const chest = await makeItem({
		function: "Chest",
		name: "Rare Chest",
		price: 100,
		quality: "Rare",
	});
	// A pass gives the chest: no shop sells one (#1770).
	await makePass(chest._id, { ...OLD_PASS, endsAt: inDays(5) });
	const item = await makeItem({ price: 500, quality: "Rare" });
	const way = (await waysOf(item)).find(({ source }) => source === "chest");
	expect(way?.label).toBe("Rare Chest");
	expect(way?.href).toContain(String(chest._id));
	// The priced chest is in its own pool, so the two share it.
	expect(way?.chance).toBeCloseTo((100 - CHEST_UPGRADE_CHANCE_PCT) / 2, 6);
});

test("the Supply Store counts while the offer is on sale", async () => {
	const [live, over, never] = await Promise.all([
		makeItem({ price: 0 }),
		makeItem({ price: 0 }),
		makeItem({ price: 0 }),
	]);
	const offer = { currency: "gems" as const, price: 300, title: "Offer" };
	await SupplyOfferModel.create([
		{
			...offer,
			items: [{ itemId: live._id, quantity: 1 }],
			startsAt: inDays(-1),
		},
		{
			...offer,
			endsAt: inDays(-1),
			items: [{ itemId: over._id, quantity: 1 }],
			startsAt: inDays(-2),
		},
		// Staff ended it before it opened (#5320).
		{
			...offer,
			endsAt: inDays(-3),
			items: [{ itemId: never._id, quantity: 1 }],
			startsAt: inDays(-2),
		},
	]);
	expect(await waysOf(live)).toMatchObject([
		{
			href: "/supply",
			label: "Supply Store",
			price: { amount: 300, currency: "gems" },
			state: "now",
		},
	]);
	expect(await waysOf(over)).toMatchObject([
		{ label: "Was in the Supply Store", state: "past" },
	]);
	expect((await waysOf(never)).map(({ label }) => label)).not.toContain(
		"Was in the Supply Store"
	);
});

test("a Supply Store order is not a sale of the Shop", async () => {
	const [supplyOnly, both] = await Promise.all([
		makeItem({ price: 0, sold: 2 }),
		makeItem({ price: 0, sold: 3 }),
	]);
	const id = () => new mongoose.Types.ObjectId();
	await SupplyOrderModel.create({
		buyerId: id(),
		currency: "gems",
		deliverAt: NOW,
		items: [
			{ itemId: supplyOnly._id, quantity: 2 },
			{ itemId: both._id, quantity: 2 },
		],
		offerId: id(),
		price: 300,
		purchaseId: id(),
		recipientId: id(),
	});
	expect(await waysOf(supplyOnly)).toEqual([]);
	// One copy more than the Supply Store sold: the Shop had it once.
	expect(await waysOf(both)).toMatchObject([
		{ label: "Was sold in the Shop", source: "shop", state: "past" },
	]);
});

test("an item without a source is on the staff list, a coming one is not", async () => {
	const lost = await makeItem({ price: 0 });
	const coming = await makeItem({ price: 0 });
	await makePass(coming._id, {
		endsAt: inDays(60),
		name: "Next pass",
		slug: "next-pass",
		startsAt: inDays(30),
	});
	// Players are not told about the pass before it opens.
	expect(await waysOf(coming)).toEqual([]);
	expect(await noSourceItemIds()).toEqual([String(lost._id)]);
});

test("an enchanted item is not on the staff list of items without a source", async () => {
	const base = await makeItem({ price: 500 });
	const made = await makeItem({
		enchanted: true,
		parentId: base._id,
		price: 0,
		quality: "Epic",
	});
	expect(await noSourceItemIds()).not.toContain(String(made._id));
	const page = await catalogDetail(String(made._id));
	expect(page?.ways.map((way) => way.label)).toEqual(["Enchanting"]);
});

describe("an item made after the snapshot (#3722)", () => {
	const UNKNOWN = { more: 0, status: "unknown" as const, way: null };

	test("a new Chemistry Set names its chests, on its card and its page", async () => {
		const lost = await makeItem({ price: 0 });
		expect(await catalogHowToGet(String(lost._id))).toEqual(UNKNOWN);
		const set = await makeItem({
			price: 0,
			quality: "Grand",
			type: CHEMISTRY_SET_TYPE,
		});
		const label = `Rare bonus of ${CHEMISTRY_RULES.chestDrop.chestQuality} chests`;
		expect(await catalogHowToGet(String(set._id))).toMatchObject({
			status: "now",
			way: { label, source: "chest" },
		});
		const page = await catalogDetail(String(set._id));
		expect(page?.item.status).toBe("now");
		expect(page?.ways.map((way) => way.label)).toEqual([label]);
		// An item the snapshot holds and has no source for still says so.
		expect(await catalogHowToGet(String(lost._id))).toEqual(UNKNOWN);
	});

	test("a new Titanium copy is known by the item it was made of", async () => {
		const base = await makeItem({ price: 500 });
		await catalogHowToGet(String(base._id));
		const copy = await makeItem({
			parentId: base._id,
			price: 0,
			quality: "Titanium",
		});
		expect(await catalogHowToGet(String(copy._id))).toMatchObject({
			status: "now",
			way: { source: "staff" },
		});
	});

	test("the history of a new item is read before the shared one ends", async () => {
		const [old, later] = [
			await makeItem({ price: 0 }),
			await makeItem({ price: 0 }),
		];
		await wasDropped(old._id, 990_000_001);
		const drops = { status: "now", way: { label: "Drops" } };
		expect(await catalogHowToGet(String(old._id))).toMatchObject(drops);
		expect(await catalogHowToGet(String(later._id))).toEqual(UNKNOWN);

		const item = await makeItem({ price: 0 });
		await wasDropped(item._id, 990_000_002);
		expect(await catalogHowToGet(String(item._id))).toMatchObject(drops);
		// The next snapshot, still with the shared history from before.
		clearCache("items:catalog:snapshot");
		expect(await catalogHowToGet(String(old._id))).toMatchObject(drops);
		expect(await catalogHowToGet(String(item._id))).toMatchObject(drops);
	});

	test("one that tells no source says nothing until the snapshot has it", async () => {
		await catalogHowToGet(String((await makeItem({ price: 500 }))._id));
		const blank = await makeItem({ price: 0 });
		expect(await catalogHowToGet(String(blank._id))).toBeNull();
		clearCache("items:catalog:");
		expect(await catalogHowToGet(String(blank._id))).toEqual(UNKNOWN);
	});
});

test("pets are not listed, but their type stays in the filter (#3608)", async () => {
	const hat = await makeItem({ price: 500 });
	const pet = await makeItem({ price: 0, type: "Pet" });
	const query = {
		limit: 10,
		order: "newest" as const,
		page: 1,
		quality: "",
		search: "",
		season: "",
		source: "" as const,
		status: "" as const,
		tradable: "" as const,
		type: "",
	};
	const page = await listCatalogItems(query);
	expect(page.items.map((item) => item.id)).toEqual([String(hat._id)]);
	// The item picker of the text boxes asks for them.
	const picker = await listCatalogItems({ ...query, pets: "yes" });
	expect(picker.items.some((item) => item.id === String(pet._id))).toBe(
		PETS_PUBLIC
	);
	expect(page.facets.types.includes("Pet")).toBe(PETS_PUBLIC);
	expect(await noSourceItemIds()).not.toContain(String(pet._id));
});

test("the Source filter finds the Titanium copies staff give", async () => {
	const base = await makeItem({ price: 500 });
	const copy = await makeItem({
		parentId: base._id,
		price: 0,
		quality: "Titanium",
	});
	expect(await noSourceItemIds()).toEqual([]);
	const page = await listCatalogItems({
		limit: 10,
		order: "newest",
		page: 1,
		quality: "",
		search: "",
		season: "",
		source: "staff",
		status: "now",
		tradable: "",
		type: "",
	});
	expect(page.items.map((item) => item.id)).toEqual([String(copy._id)]);
});

test("the availability filter of the catalog, without pets before their release", async () => {
	const sold = await makeItem({ price: 500 });
	const egg = await makeItem({ price: 500, type: "Pet Egg" });
	const gone = await makeItem({ price: 0 });
	await makePass(gone._id, OLD_PASS);
	const idsOf = async (status: "gone" | "now") => {
		const page = await listCatalogItems({
			limit: 10,
			order: "newest",
			page: 1,
			quality: "",
			search: "",
			season: "",
			source: "",
			status,
			tradable: "",
			type: "",
		});
		return page.items.map((item) => item.id);
	};
	expect(new Set(await idsOf("now"))).toEqual(
		new Set((PETS_PUBLIC ? [sold, egg] : [sold]).map(({ _id }) => String(_id)))
	);
	expect(await idsOf("gone")).toEqual([String(gone._id)]);
});
