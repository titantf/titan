// Economy tests for the inventory services: sell, chests, use, holds,
// collection and loadout. Copies leaving and racing actions are in
// inventory-lifecycle.test.ts; shared setup in inventory.fixtures.ts.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	BankItemModel,
	InventoryItemModel,
	LedgerEntryModel,
	mongoose,
	PLUS_LIFETIME,
	ProfileModel,
	StoreItemModel,
	XpDayModel,
} from "@hype/db";
import { roleTitleSyncsSettled } from "../titles/role-sync-soon";
import { PLUS_GIFT_MS, primaryAction, sellPrice } from "./catalog";
import { craftSet, openChest } from "./chests";
import { slotIntoCollection } from "./collection";
import { collectionBook } from "./collection-book";
import { InventoryError } from "./errors";
import { releaseHeldItems } from "./holds";
import {
	credits,
	currentOwner,
	holdRef,
	makeItem,
	settle,
	setupInventoryDatabase,
	stake,
} from "./inventory.fixtures";
import { deleteItem, type Owner, sellItem, setFavourite } from "./items";
import { equipItem } from "./loadout";
import { listInventory } from "./queries";
import { stakeableRows } from "./stakeable";
import { grantItems } from "./testing";
import { applyItem } from "./use";

setupInventoryDatabase();

let owner: Owner;
beforeEach(() => {
	owner = currentOwner();
});

describe("sell", () => {
	test("pays 60% of the sale price and removes the item", async () => {
		const item = await makeItem({ price: 1000, sale: 0.5 });
		const [id] = await grantItems(owner, item._id);
		const res = await sellItem(owner, String(id));
		expect(res.payout).toBe(300);
		expect(await credits()).toBe(300);
		expect(await InventoryItemModel.countDocuments()).toBe(0);
	});

	test("refuses favourites, free items and gift cards", async () => {
		const priced = await makeItem({ price: 1000 });
		const [fav] = await grantItems(owner, priced._id);
		await setFavourite(owner, String(fav), true);
		await expect(sellItem(owner, String(fav))).rejects.toBeInstanceOf(
			InventoryError
		);
		const free = await makeItem({ price: 0 });
		const [freeId] = await grantItems(owner, free._id);
		await expect(sellItem(owner, String(freeId))).rejects.toThrow();
		expect(sellPrice({ function: "Item_Gift10", price: 1000 })).toBe(0);
		expect(await credits()).toBe(0);
	});

	test("concurrent sells of one item pay out exactly once", async () => {
		const item = await makeItem({ price: 1000 });
		const [id] = await grantItems(owner, item._id);
		const results = await settle(
			Array.from({ length: 10 }, () => sellItem(owner, String(id)))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await credits()).toBe(600);
		expect(
			await LedgerEntryModel.countDocuments({ reason: "inventory.sell" })
		).toBe(1);
	});

	test("cannot sell or delete someone else's item", async () => {
		const item = await makeItem({ price: 1000 });
		const other: Owner = {
			steamId: "76561197960265731",
			userId: new mongoose.Types.ObjectId(),
		};
		const [id] = await grantItems(other, item._id);
		await expect(sellItem(owner, String(id))).rejects.toThrow();
		await expect(deleteItem(owner, String(id))).rejects.toThrow();
		expect(await InventoryItemModel.countDocuments()).toBe(1);
	});
});

describe("chests", () => {
	test("opening consumes the chest and grants one item; parallel opens win once", async () => {
		const chest = await makeItem({
			function: "Chest",
			price: 100,
			quality: "Rare",
		});
		await makeItem({ price: 500, quality: "Rare" });
		await makeItem({ price: 500, quality: "Epic" });
		await makeItem({ function: "Item_Gift10", price: 500, quality: "Rare" });
		const [id] = await grantItems(owner, chest._id);
		const results = await settle(
			Array.from({ length: 8 }, () => openChest(owner, String(id)))
		);
		const ok = results.filter((r) => r.status === "fulfilled");
		expect(ok).toHaveLength(1);
		const rows = await InventoryItemModel.find({ userId: owner.userId }).lean();
		expect(rows).toHaveLength(1);
		const reward = await StoreItemModel.findById(rows[0]?.itemId).lean();
		expect(["Rare", "Epic"]).toContain(reward?.quality ?? "");
		expect(reward?.function).not.toContain("Gift");
	});

	test("a chest with no possible drop is not consumed", async () => {
		const chest = await makeItem({
			function: "Chest",
			price: 0,
			quality: "Mythic",
		});
		const [id] = await grantItems(owner, chest._id);
		await expect(openChest(owner, String(id))).rejects.toThrow();
		expect(await InventoryItemModel.countDocuments()).toBe(1);
	});
});

describe("use item", () => {
	test("gift card credits $N once even when used concurrently", async () => {
		const card = await makeItem({ function: "Item_Gift10", price: 1000 });
		const [id] = await grantItems(owner, card._id);
		const results = await settle(
			Array.from({ length: 6 }, () => applyItem(owner, String(id)))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await credits()).toBe(1000);
	});

	test("Shelf Expander adds shelves: Epic +1, Legendary +2", async () => {
		const epic = await makeItem({
			function: "Item_BackpackExpander",
			quality: "Epic",
		});
		const legendary = await makeItem({
			function: "Item_BackpackExpander",
			quality: "Legendary",
		});
		const [a] = await grantItems(owner, epic._id);
		const [b] = await grantItems(owner, legendary._id);
		expect((await applyItem(owner, String(a))).message).toBe(
			"Your market stall now has 6 shelves."
		);
		expect((await applyItem(owner, String(b))).message).toBe(
			"Your market stall now has 8 shelves."
		);
		const profile = await ProfileModel.findOne({ userId: owner.userId }).lean();
		expect(profile?.maxSlots).toBe(300);
		expect(await InventoryItemModel.countDocuments()).toBe(0);
	});

	test("Shelf Expander stops at 30 shelves and is not consumed", async () => {
		const exp = await makeItem({
			function: "Item_BackpackExpander",
			quality: "Legendary",
		});
		// 29 shelves: a Legendary (+2) would make 31.
		await ProfileModel.updateOne({ userId: owner.userId }, { maxSlots: 2400 });
		const [id] = await grantItems(owner, exp._id);
		await expect(applyItem(owner, String(id))).rejects.toThrow("30 shelves");
		expect(await InventoryItemModel.countDocuments()).toBe(1);
		// An old account far past the cap (Backpack Expanders) is refused too.
		await ProfileModel.updateOne(
			{ userId: owner.userId },
			{ maxSlots: 29_900 }
		);
		await expect(applyItem(owner, String(id))).rejects.toThrow("30 shelves");
		expect(await InventoryItemModel.countDocuments()).toBe(1);
	});

	test("a Titan+ Pass adds its days, and is not consumed with lifetime Titan+", async () => {
		const pass = await makeItem({ function: "Item_GiftPlus" });
		const [first, second] = await grantItems(owner, pass._id, 2);
		const mine = { userId: owner.userId };
		const passes = () =>
			InventoryItemModel.countDocuments({ ...mine, itemId: pass._id });
		const until = async () =>
			(await ProfileModel.findOne(mine).lean())?.plusUntil?.getTime();
		const paid = Date.now() + 86_400_000;
		await ProfileModel.updateOne(mine, { plusUntil: new Date(paid) });
		await applyItem(owner, String(first));
		await roleTitleSyncsSettled();
		expect(await until()).toBe(paid + PLUS_GIFT_MS);
		expect(await passes()).toBe(1);

		await ProfileModel.updateOne(mine, { plusUntil: PLUS_LIFETIME });
		await expect(applyItem(owner, String(second))).rejects.toMatchObject({
			code: "PLUS_LIFETIME",
		});
		expect(await until()).toBe(PLUS_LIFETIME.getTime());
		expect(await passes()).toBe(1);
	});

	test("Item_Mystery consumes the bundle and grants 5× 2330 + 5× 2331", async () => {
		const bundle = await makeItem({ function: "Item_Mystery" });
		const [a, b] = await Promise.all([
			makeItem({ legacyId: 2330, name: "Naughty Chest" }),
			makeItem({ legacyId: 2331, name: "Nice Chest" }),
		]);
		const [id] = await grantItems(owner, bundle._id);
		const result = await applyItem(owner, String(id));
		expect(result.consumed).toBe(true);
		// The answer names what came out of it.
		expect(result.message).toBe(
			"Merry Christmas! You got 5× Naughty Chest and 5× Nice Chest."
		);
		const rows = await InventoryItemModel.find({
			deleted: { $ne: true },
			userId: owner.userId,
		}).lean();
		const count = (itemId: unknown) =>
			rows.filter((r) => String(r.itemId) === String(itemId)).length;
		expect(count(a?._id)).toBe(5);
		expect(count(b?._id)).toBe(5);
		expect(count(bundle._id)).toBe(0);
		expect(rows).toHaveLength(10);
		// Used up: a second use finds nothing.
		await expect(applyItem(owner, String(id))).rejects.toBeInstanceOf(
			InventoryError
		);
	});

	test("Item_Mystery with a reward definition missing consumes nothing (rollback)", async () => {
		const bundle = await makeItem({ function: "Item_Mystery" });
		await makeItem({ legacyId: 2330 });
		const [id] = await grantItems(owner, bundle._id);
		await expect(applyItem(owner, String(id))).rejects.toMatchObject({
			code: "REWARD_MISSING",
		});
		const rows = await InventoryItemModel.find({
			deleted: { $ne: true },
			userId: owner.userId,
		}).lean();
		expect(rows.map((r) => String(r.itemId))).toEqual([String(bundle._id)]);
	});

	test("Item_EXPPack<N> adds N XP once; a malformed pack is not usable", async () => {
		const pack = await makeItem({ function: "Item_EXPPack250" });
		const [id] = await grantItems(owner, pack._id);
		const results = await settle(
			Array.from({ length: 4 }, () => applyItem(owner, String(id)))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		const score = async () =>
			(await ProfileModel.findOne({ userId: owner.userId }).lean())?.score ?? 0;
		expect(await score()).toBe(250);
		// The profile graph's day row got the same XP, once, none of it as XP
		// earned in game.
		const days = await XpDayModel.find({ steamId: owner.steamId }).lean();
		expect(days.map((d) => [d.date, d.xp, d.gameXp])).toEqual([
			[new Date().toISOString().slice(0, 10), 250, 0],
		]);
		const broken = await makeItem({ function: "Item_EXPPack0" });
		const [bad] = await grantItems(owner, broken._id);
		await expect(applyItem(owner, String(bad))).rejects.toMatchObject({
			code: "NOT_USABLE",
		});
		expect(await score()).toBe(250);
	});

	test("collection XP gets the rebirth boost, an EXP pack gives its label XP", async () => {
		await ProfileModel.updateOne(
			{ userId: owner.userId },
			{
				$set: {
					rebirth: { at: new Date(), count: 1, spentXp: 0 },
					score: 0,
				},
			}
		);
		const pack = await makeItem({ function: "Item_EXPPack250" });
		const [packId] = await grantItems(owner, pack._id);
		expect((await applyItem(owner, String(packId))).message).toBe(
			"You have applied 250 XP onto your account. Boosts don't apply to packs, and levels from packs don't give level rewards."
		);
		const emote = await makeItem({ quality: "Epic", type: "Emote" });
		const [emoteId] = await grantItems(owner, emote._id);
		const slotted = await slotIntoCollection(owner, String(emoteId));
		expect(slotted.reward).toBe(750);
		const profile = await ProfileModel.findOne({ userId: owner.userId }).lean();
		expect(profile?.score).toBe(1000);
	});

	test("a cheat code is refused on the website and kept (used in game only)", async () => {
		const code = await makeItem({
			function: "Item_CheatCode_helium",
			price: 40,
		});
		const [id] = await grantItems(owner, code._id);
		await expect(applyItem(owner, String(id))).rejects.toMatchObject({
			code: "NOT_USABLE",
			message: expect.stringContaining("Use this in game from your inventory"),
		});
		expect(await InventoryItemModel.countDocuments()).toBe(1);
		expect(
			primaryAction({
				function: "Item_CheatCode_helium",
				type: "Miscellaneous",
			})
		).toBe("in-game");
		expect(sellPrice({ function: "Item_CheatCode_helium", price: 40 })).toBe(0);
	});
});

describe("holds", () => {
	test("a stake leaves the inventory and comes back under its own id", async () => {
		const item = await makeItem({ price: 100 });
		const [id] = await grantItems(owner, item._id);
		const ref = holdRef();
		const held = await stake([String(id)], ref);
		expect(held).toHaveLength(1);
		expect(await InventoryItemModel.countDocuments()).toBe(0);
		expect(await BankItemModel.findById(held[0]?.id).lean()).toMatchObject({
			deleted: false,
			locked: true,
		});
		expect(await releaseHeldItems(ref)).toBe(1);
		const back = await InventoryItemModel.find().lean();
		expect(back.map((row) => String(row._id))).toEqual([String(id)]);
		expect((await BankItemModel.findById(held[0]?.id).lean())?.deleted).toBe(
			true
		);
		// Nothing is left to give back a second time.
		expect(await releaseHeldItems(ref)).toBe(0);
		expect(await InventoryItemModel.countDocuments()).toBe(1);
	});

	test("concurrent stakes of one item take it once", async () => {
		const item = await makeItem({ price: 100 });
		const [id] = await grantItems(owner, item._id);
		const results = await settle(
			Array.from({ length: 5 }, () => stake([String(id)], holdRef()))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await InventoryItemModel.countDocuments()).toBe(0);
		expect(await BankItemModel.countDocuments()).toBe(1);
	});

	test("all or nothing: one missing item leaves every item in the inventory", async () => {
		const item = await makeItem({ price: 100 });
		const [id] = await grantItems(owner, item._id);
		const missing = String(new mongoose.Types.ObjectId());
		await expect(stake([String(id), missing], holdRef())).rejects.toMatchObject(
			{ code: "ITEM_UNAVAILABLE" }
		);
		expect(await InventoryItemModel.countDocuments()).toBe(1);
		expect(await BankItemModel.countDocuments()).toBe(0);
	});

	test("another player's item cannot be staked", async () => {
		const item = await makeItem({ price: 100 });
		const stranger: Owner = {
			steamId: "76561197960265744",
			userId: new mongoose.Types.ObjectId(),
		};
		const [theirs] = await grantItems(stranger, item._id);
		await expect(stake([String(theirs)], holdRef())).rejects.toMatchObject({
			code: "ITEM_UNAVAILABLE",
		});
		expect(await InventoryItemModel.countDocuments()).toBe(1);
	});

	test("a favourite is refused and nothing leaves the inventory", async () => {
		const item = await makeItem({ price: 100 });
		const [plain, loved] = await grantItems(owner, item._id, 2);
		await setFavourite(owner, String(loved), true);
		await expect(
			stake([String(plain), String(loved)], holdRef())
		).rejects.toMatchObject({ code: "FAVOURITE" });
		expect(await InventoryItemModel.countDocuments()).toBe(2);
		expect(await BankItemModel.countDocuments()).toBe(0);
		const offered = await stakeableRows(owner.userId);
		expect(offered.map((row) => String(row._id))).toEqual([String(plain)]);
	});

	test("an old stack gives one unit and keeps the rest", async () => {
		const item = await makeItem({ price: 100 });
		const stack = await InventoryItemModel.create({
			itemId: item._id,
			quantity: 3,
			steamId: owner.steamId,
			userId: owner.userId,
		});
		const ref = holdRef();
		await stake([String(stack._id)], ref);
		expect(
			(await InventoryItemModel.findById(stack._id).lean())?.quantity
		).toBe(2);
		expect(await releaseHeldItems(ref)).toBe(1);
		const rows = await InventoryItemModel.find().sort({ quantity: 1 }).lean();
		expect(rows.map((row) => row.quantity)).toEqual([1, 2]);
	});
});

describe("collection + cards", () => {
	test("slotting awards XP by rarity and refuses duplicates", async () => {
		const item = await makeItem({ price: 100, quality: "Epic", type: "Emote" });
		const [a, b] = await grantItems(owner, item._id, 2);
		const res = await slotIntoCollection(owner, String(a));
		expect(res.reward).toBe(500);
		await expect(slotIntoCollection(owner, String(b))).rejects.toThrow();
		const profile = await ProfileModel.findOne({ userId: owner.userId }).lean();
		expect(profile?.score).toBe(500);
		const days = await XpDayModel.find({ steamId: owner.steamId }).lean();
		// The book's XP is not XP earned in game.
		expect(days.map((d) => [d.xp, d.gameXp])).toEqual([[500, 0]]);
		const book = await collectionBook(owner.userId, "book", true);
		const emotes = book.sections.find((s) => s.title === "Emotes");
		expect(emotes?.count).toBe(1);
	});

	test("crafting the nine consumes one of each card and grants 10 rolls", async () => {
		const cards = await Promise.all(
			Array.from({ length: 9 }, (_, i) =>
				makeItem({ legacyId: 3201 + i, type: "Trading Card" })
			)
		);
		await Promise.all(
			["Uncommon", "Rare", "Epic", "Legendary"].map((quality) =>
				makeItem({ price: 100, quality })
			)
		);
		await expect(craftSet(owner, 1)).rejects.toThrow();
		await Promise.all(cards.map((card) => grantItems(owner, card._id)));
		const rewards = await craftSet(owner, 1);
		expect(rewards).toHaveLength(10);
		const granted = rewards.reduce((n, r) => n + r.quantity, 0);
		expect(await InventoryItemModel.countDocuments()).toBe(granted);
	});
});

describe("loadout + listing", () => {
	test("equip validates slot category and listing sorts by price", async () => {
		const emote = await makeItem({ price: 300, type: "Emote" });
		const trail = await makeItem({ price: 100, type: "Trail" });
		const [e] = await grantItems(owner, emote._id);
		const [t] = await grantItems(owner, trail._id);
		await equipItem(owner, String(e), 0, 2);
		await expect(equipItem(owner, String(t), 0, 2)).rejects.toThrow();
		const page = await listInventory(owner.userId, {
			limit: 10,
			mode: "inspect",
			order: 5,
			page: 1,
		});
		expect(page.items.map((i) => i.id)).toEqual([String(e), String(t)]);
	});
});
