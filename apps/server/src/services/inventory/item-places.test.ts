// The places of an item (#1619): the links of the item popover and the item
// window, for its owner, for another player and signed out.
import { beforeEach, describe, expect, test } from "bun:test";
import { MEDAL_ITEM_TYPE } from "@hype/contracts/medal-items";
import { InventoryItemModel, MarketListingModel, mongoose } from "@hype/db";

import { slotIntoCollection } from "./collection";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { itemPlaces } from "./item-places";
import type { Owner } from "./items";
import { listInventory } from "./queries";
import { grantItems } from "./testing";

setupInventoryDatabase();

let owner: Owner;
let me: mongoose.Types.ObjectId;
beforeEach(async () => {
	owner = currentOwner();
	me = new mongoose.Types.ObjectId(String(owner.userId));
	await MarketListingModel.deleteMany({});
});

const trail = (fields: Record<string, unknown> = {}) =>
	makeItem({ price: 1000, quality: "Epic", type: "Trail", ...fields });

describe("what everyone sees", () => {
	test("the page that sells the item, opened on it", async () => {
		const sold = await trail();
		const card = await makeItem({ function: "Item_Gift10", price: 1000 });
		const retired = await trail({ retiredAt: new Date() });
		const shops = await Promise.all(
			[sold, card, retired].map(
				async (item) => (await itemPlaces(String(item._id), null))?.shop
			)
		);
		expect(shops).toEqual([
			`/shop?item=${sold._id}`,
			`/gifts?item=${card._id}`,
			null,
		]);
	});

	test("a sold-out item is in no shop, one sold for gems is (#6705)", async () => {
		const limited = { limitSold: 3, shopLimit: 3 };
		const gone = await trail(limited);
		const left = await trail({ ...limited, shopLimit: 4 });
		const gems = await trail({ currency: "gems", currencyPrice: 50, price: 0 });
		const shops = await Promise.all(
			[gone, left, gems].map(
				async (item) => (await itemPlaces(String(item._id), null))?.shop
			)
		);
		expect(shops).toEqual([
			null,
			`/shop?item=${left._id}`,
			`/shop?item=${gems._id}`,
		]);
	});

	test("how many are on the market, and the cheapest", async () => {
		const item = await trail();
		expect((await itemPlaces(String(item._id), null))?.market).toEqual({
			listed: 0,
			lowest: null,
		});
		await MarketListingModel.create(
			[700, 500].map((price) => ({
				itemId: item._id,
				price,
				sellerId: me,
				status: "active" as const,
			}))
		);
		expect((await itemPlaces(String(item._id), null))?.market).toEqual({
			listed: 2,
			lowest: 500,
		});
	});

	test("no market for what can never be listed", async () => {
		const medal = await makeItem({ type: MEDAL_ITEM_TYPE });
		expect((await itemPlaces(String(medal._id), null))?.market).toBeNull();
	});

	test("nothing of a player when signed out, and null for no item", async () => {
		const item = await trail({ legacyId: 4021 });
		expect(await itemPlaces("4021", null)).toMatchObject({
			book: null,
			itemId: String(item._id),
			owned: 0,
		});
		expect(await itemPlaces("4022", null)).toBeNull();
	});
});

describe("the collection book", () => {
	test("an own copy can go in, with the XP it gives", async () => {
		const item = await trail();
		const [id] = await grantItems(owner, item._id, 2);
		const row = await InventoryItemModel.findById(id).lean();
		const ready = {
			book: { collected: false, copyId: String(id), xp: 500 },
			owned: 2,
		};
		const ref = String(item._id);
		expect(await itemPlaces(ref, me, String(id))).toMatchObject(ready);
		expect(await itemPlaces(ref, me, String(row?.serial))).toMatchObject(ready);
		// Without a copy there is nothing to use up, only the place in the book.
		expect((await itemPlaces(ref, me))?.book?.copyId).toBeNull();
	});

	test("an item in the book is marked, and no second copy goes in", async () => {
		const item = await trail();
		const [first, second] = await grantItems(owner, item._id, 2);
		await slotIntoCollection(owner, String(first));
		expect(
			await itemPlaces(String(item._id), me, String(second))
		).toMatchObject({
			book: { collected: true, copyId: null },
			owned: 1,
		});
	});

	test("nobody uses up another player's copy or a wrapped one", async () => {
		const item = await trail();
		const ref = String(item._id);
		const other: Owner = {
			steamId: "76561197960265731",
			userId: new mongoose.Types.ObjectId(),
		};
		const [theirs] = await grantItems(other, item._id);
		expect(await itemPlaces(ref, me, String(theirs))).toMatchObject({
			book: { copyId: null },
			owned: 0,
		});
		const [present] = await grantItems(owner, item._id);
		await InventoryItemModel.updateOne(
			{ _id: present },
			{ $set: { wrap: { at: new Date(), by: other.userId } } }
		);
		expect(await itemPlaces(ref, me, String(present))).toMatchObject({
			book: { copyId: null },
			owned: 0,
		});
	});

	test("an item without a place in it has no book", async () => {
		const free = await trail({ price: 0 });
		const [id] = await grantItems(owner, free._id);
		expect(
			(await itemPlaces(String(free._id), me, String(id)))?.book
		).toBeNull();
	});

	test("marks and filters the owner's own list only", async () => {
		const inside = await trail({ name: "Sparkles" });
		const outside = await trail({ name: "Smoke" });
		const [slotted] = await grantItems(owner, inside._id, 2);
		await grantItems(owner, outside._id);
		await slotIntoCollection(owner, String(slotted));
		const page = {
			facets: true,
			limit: 24,
			mode: "inspect",
			order: 5,
			page: 1,
		} as const;
		const viewer = { id: String(owner.userId) };
		const all = await listInventory(owner.userId, page, viewer);
		expect(all.facets?.book).toEqual({ in: 1, missing: 1 });
		expect(
			all.items.filter((row) => row.inBook).map((row) => row.name)
		).toEqual(["Sparkles"]);
		const missing = await listInventory(
			owner.userId,
			{ ...page, book: "missing" },
			viewer
		);
		expect(missing.items.map((row) => row.name)).toEqual(["Smoke"]);
		const guest = await listInventory(
			owner.userId,
			{ ...page, book: "missing" },
			null
		);
		expect(guest.items).toHaveLength(2);
		expect(guest.items.some((row) => row.inBook)).toBe(false);
	});
});
