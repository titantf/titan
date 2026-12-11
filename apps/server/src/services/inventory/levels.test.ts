// Item levels: rolled once by the server at grant from the definition's range,
// kept unchanged while a game holds the copy, shown on inventory reads.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	BankItemModel,
	InventoryItemModel,
	LoadoutSlotModel,
	MarketListingModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";
import { createListing, removeListing } from "../market/listings";
import { holdItems, releaseHeldItems } from "./holds";
import type { Owner } from "./items";
import { keptLevel, rollItemLevel, rollLevelIn } from "./levels";
import { inspectItem, listInventory } from "./queries";
import { grantItems } from "./testing";

describe("level rolls (no database)", () => {
	test("both ends are reachable and nothing falls outside", () => {
		const seen = new Set<number>();
		for (let i = 0; i < 400; i += 1) {
			const level = rollLevelIn({ max: 5, min: 3 });
			expect(level).toBeGreaterThanOrEqual(3);
			expect(level).toBeLessThanOrEqual(5);
			seen.add(level);
		}
		expect([...seen].sort()).toEqual([3, 4, 5]);
	});

	test("fixed range never calls the RNG", () => {
		const rng = () => {
			throw new Error("called");
		};
		expect(rollLevelIn({ max: 9, min: 9 }, rng)).toBe(9);
	});

	test("no range, no level", () => {
		expect(rollItemLevel({ maxLevel: 0, minLevel: 0 })).toBeUndefined();
		expect(rollItemLevel(null)).toBeUndefined();
	});

	test("keptLevel rejects anything that is not a stored level", () => {
		expect(keptLevel(42)).toBe(42);
		for (const bad of [0, 101, 1.5, "42", null, undefined, Number.NaN, {}]) {
			expect(keptLevel(bad)).toBeUndefined();
		}
	});
});

const DB_URL = SERVER_TEST_DB_URL;
const MODELS = [
	StoreItemModel,
	InventoryItemModel,
	BankItemModel,
	ProfileModel,
	MarketListingModel,
	LoadoutSlotModel,
];
let owner: Owner;
let seq = 0;

async function makeItem(fields: Record<string, unknown>) {
	seq += 1;
	const doc = await StoreItemModel.create({
		name: `Level Item ${seq}`,
		quality: "Common",
		type: "Trail",
		...fields,
	});
	return doc;
}

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await Promise.all(
		MODELS.map((m) => m.createCollection().then(() => m.syncIndexes()))
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(async () => {
	await Promise.all(MODELS.map((m) => m.collection.deleteMany({})));
	const userId = new mongoose.Types.ObjectId();
	owner = { steamId: "76561197960265730", userId };
	await ProfileModel.create({ steamId: owner.steamId, userId });
});

describe("grantItems levels", () => {
	test("each copy rolls its own level inside the definition's range", async () => {
		const item = await makeItem({ maxLevel: 20, minLevel: 10 });
		const ids = await grantItems(owner, item._id, 30);
		const rows = await InventoryItemModel.find({ _id: { $in: ids } }).lean();
		expect(rows).toHaveLength(30);
		for (const row of rows) {
			expect(row.level).toBeGreaterThanOrEqual(10);
			expect(row.level).toBeLessThanOrEqual(20);
		}
		// 30 rolls over 11 values: all equal would mean one roll for all copies.
		expect(new Set(rows.map((r) => r.level)).size).toBeGreaterThan(1);
	});

	test("fixed level and no level", async () => {
		const fixed = await makeItem({ maxLevel: 0, minLevel: 7 });
		const none = await makeItem({});
		const [a] = await grantItems(owner, fixed._id);
		const [b] = await grantItems(owner, none._id);
		expect((await InventoryItemModel.findById(a).lean())?.level).toBe(7);
		const plain = await InventoryItemModel.findById(b).lean();
		expect(plain && "level" in plain).toBe(false);
	});

	test("a caller value cannot set the level", async () => {
		const item = await makeItem({ maxLevel: 3, minLevel: 3 });
		// GrantOptions has no level field; extra keys from a caller are ignored.
		const [id] = await grantItems(owner, item._id, 1, undefined, {
			level: 100,
		} as unknown as Parameters<typeof grantItems>[4]);
		expect((await InventoryItemModel.findById(id).lean())?.level).toBe(3);
	});

	test("the schema refuses out of range levels written directly", async () => {
		const item = await makeItem({});
		await expect(
			InventoryItemModel.create({
				itemId: item._id,
				level: 101,
				steamId: owner.steamId,
				userId: owner.userId,
			})
		).rejects.toThrow();
	});
});

describe("levels on reads and through a hold", () => {
	test("copies view, inspect and a hold keep the rolled level", async () => {
		const item = await makeItem({ maxLevel: 90, minLevel: 1 });
		const [id] = await grantItems(owner, item._id);
		const rolled = (await InventoryItemModel.findById(id).lean())?.level;
		expect(typeof rolled).toBe("number");

		const page = await listInventory(owner.userId, {
			limit: 20,
			mode: "inspect",
			order: 3,
			page: 1,
		} as Parameters<typeof listInventory>[1]);
		expect(page.items[0]?.level).toBe(rolled);
		expect(page.items[0]?.levelRange).toEqual({ max: 90, min: 1 });
		expect(page.items[0]?.typeExplanation).toContain("trail");

		const inspected = await inspectItem(String(id));
		expect(inspected?.item.level).toBe(rolled);

		const ref = { refId: new mongoose.Types.ObjectId(), refType: "Coinflip" };
		const [held] = await withTransaction((session) =>
			holdItems(owner.userId, [String(id)], ref, session)
		);
		expect((await BankItemModel.findById(held?.id).lean())?.level).toBe(rolled);
		await releaseHeldItems(ref);
		const back = await InventoryItemModel.findById(id).lean();
		expect(back?.level).toBe(rolled);
	});

	test("grouped view shows no single level", async () => {
		const item = await makeItem({ maxLevel: 50, minLevel: 1 });
		await grantItems(owner, item._id, 2);
		const page = await listInventory(owner.userId, {
			limit: 20,
			mode: "group",
			order: 3,
			page: 1,
		} as Parameters<typeof listInventory>[1]);
		expect(page.items[0]?.count).toBe(2);
		expect(page.items[0]?.level).toBeUndefined();
	});

	test("a Black Market listing keeps the level when the item comes back", async () => {
		const item = await makeItem({ maxLevel: 100, minLevel: 1, price: 1000 });
		const [id] = await grantItems(owner, item._id);
		const rolled = (await InventoryItemModel.findById(id).lean())?.level;
		const actor = { name: "Seller", ...owner };
		const listing = await createListing(actor, String(id), 1000);
		expect(await InventoryItemModel.countDocuments({ _id: id })).toBe(0);
		await removeListing(actor, listing.id);
		const back = await InventoryItemModel.findOne({
			itemId: item._id,
			userId: owner.userId,
		}).lean();
		expect(back?.level).toBe(rolled);
	});
});
