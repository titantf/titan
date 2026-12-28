// Economy tests for the inventory services, part 2: what happens when the
// last copy leaves (loadout release, sell-back, delete) and actions that race
// (collection slots, crafting, held items going to a winner, the titanium
// grant). Shared setup
// in inventory.fixtures.ts.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	ActivityModel,
	BankItemModel,
	CollectionSlotModel,
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
	NotificationModel,
	ServerLogModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { sellPrice } from "./catalog";
import { craftSet } from "./chests";
import { slotIntoCollection } from "./collection";
import { awardHeldItems, releaseHeldItems } from "./holds";
import {
	currentOwner,
	holdRef,
	makeItem,
	settle,
	setupInventoryDatabase,
	stake,
} from "./inventory.fixtures";
import { deleteItem, type Owner, sellItem, setFavourite } from "./items";
import { equipItem, pruneLoadout } from "./loadout";
import { getLoadout } from "./loadout-read";
import { grantItems } from "./testing";
import { grantTitanium } from "./titanium";
import { applyItem } from "./use";

setupInventoryDatabase();

let owner: Owner;
beforeEach(() => {
	owner = currentOwner();
});

/* ---------------------- loadout release on removal ----------------------- */

const EMOTE_SLOT = 2;

async function equippedEmote() {
	const item = await makeItem({ price: 1000, type: "Emote" });
	const [id] = await grantItems(owner, item._id);
	await equipItem(owner, String(id), 0, EMOTE_SLOT);
	return { id: String(id), item };
}

const slotCount = () =>
	LoadoutSlotModel.countDocuments({ userId: owner.userId });

describe("loadout is released when the last copy leaves", () => {
	test("sell unequips the last copy but keeps the slot while a copy remains", async () => {
		const { id, item } = await equippedEmote();
		const [second] = await grantItems(owner, item._id);
		await sellItem(owner, id);
		expect(await slotCount()).toBe(1);
		await sellItem(owner, String(second));
		expect(await slotCount()).toBe(0);
	});

	test("delete, collection slot and use release the slot", async () => {
		const a = await equippedEmote();
		await deleteItem(owner, a.id);
		expect(await slotCount()).toBe(0);

		const b = await equippedEmote();
		await slotIntoCollection(owner, b.id);
		expect(await slotCount()).toBe(0);

		const gift = await makeItem({
			function: "Item_Gift5",
			price: 500,
			type: "Emote",
		});
		const [g] = await grantItems(owner, gift._id);
		await equipItem(owner, String(g), 0, EMOTE_SLOT);
		await applyItem(owner, String(g));
		expect(await slotCount()).toBe(0);
	});

	test("a stake releases the slot", async () => {
		const { id } = await equippedEmote();
		await stake([id], holdRef());
		expect(await slotCount()).toBe(0);
	});

	test("pruneLoadout without ids re-validates every slot; random slots stay", async () => {
		const { id } = await equippedEmote();
		await LoadoutSlotModel.create({
			itemId: null,
			preset: 1,
			slot: EMOTE_SLOT,
			steamId: owner.steamId,
			userId: owner.userId,
		});
		// Simulate a removal path that forgot to prune.
		await InventoryItemModel.deleteOne({ _id: id });
		expect(await pruneLoadout(owner.userId)).toBe(1);
		expect(await slotCount()).toBe(1);
	});

	test("getLoadout hides slots whose item is no longer owned", async () => {
		const { id } = await equippedEmote();
		await InventoryItemModel.deleteOne({ _id: id });
		const { presets } = await getLoadout(owner.userId);
		const slot = presets[0]?.slots.find((s) => s.slot === EMOTE_SLOT);
		expect(slot?.item).toBeNull();
		expect(slot?.random).toBe(false);
	});

	test("concurrent equip + sell never leaves an unowned item equipped", async () => {
		for (let round = 0; round < 5; round += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: rounds run one after another
			const item = await makeItem({ price: 1000, type: "Emote" });
			const [id] = await grantItems(owner, item._id);
			await settle<unknown>([
				equipItem(owner, String(id), 0, EMOTE_SLOT),
				sellItem(owner, String(id)),
			]);
			const slot = await LoadoutSlotModel.findOne({
				itemId: item._id,
				userId: owner.userId,
			}).lean();
			const owned = await InventoryItemModel.exists({ _id: id });
			expect(Boolean(slot) && !owned).toBe(false);
		}
	});
});

/* ------------------------- sell-back price basis ------------------------- */

describe("sell-back after a sale", () => {
	test("pays 60% of the lower of the paid and current price", async () => {
		const item = await makeItem({ price: 1000, sale: 0 });
		const [bought] = await grantItems(owner, item._id, 1, undefined, {
			paidPrice: 500,
		});
		const res = await sellItem(owner, String(bought));
		expect(res.payout).toBe(300);

		const [dropped] = await grantItems(owner, item._id);
		expect((await sellItem(owner, String(dropped))).payout).toBe(600);
	});

	test("never pays less than the seller was shown (#3885)", async () => {
		const item = await makeItem({ price: 1000 });
		const [id] = await grantItems(owner, item._id);
		const sell = (expectedPayout: number) =>
			sellItem(owner, String(id), { expectedPayout });
		// The day's sale starts while the item is open.
		await StoreItemModel.updateOne({ _id: item._id }, { $set: { sale: 0.5 } });
		await expect(sell(600)).rejects.toMatchObject({
			code: "PRICE_CHANGED",
			message: "The shop now pays $3.00 for this item. Nothing was sold.",
			status: 409,
		});
		expect(await InventoryItemModel.countDocuments({ _id: id })).toBe(1);
		// It ends again: more than was shown is paid.
		await StoreItemModel.updateOne({ _id: item._id }, { $set: { sale: 0 } });
		expect((await sell(300)).payout).toBe(600);
	});

	test("paid price survives a stake that comes back", async () => {
		const item = await makeItem({ price: 1000 });
		const [id] = await grantItems(owner, item._id, 1, undefined, {
			paidPrice: 200,
		});
		const ref = holdRef();
		await stake([String(id)], ref);
		await releaseHeldItems(ref);
		expect((await sellItem(owner, String(id))).payout).toBe(120);
	});

	test.each([
		{ type: "Badge" },
		{ type: "Medal" },
		{ titleKey: "contributor.5", type: "Player Title" },
	])("never takes a keepsake back: $type (#2019)", async (fields) => {
		const item = await makeItem({ price: 1000, ...fields });
		const [id] = await grantItems(owner, item._id);
		await expect(sellItem(owner, String(id))).rejects.toMatchObject({
			code: "NOT_SELLABLE",
		});
		expect(await InventoryItemModel.countDocuments({ _id: id })).toBe(1);
	});

	test("takes a title without a title key back (#2019)", async () => {
		const item = await makeItem({ price: 1000, type: "Player Title" });
		const [id] = await grantItems(owner, item._id);
		expect((await sellItem(owner, String(id))).payout).toBe(600);
	});

	test("unit helper", () => {
		expect(sellPrice({ price: 1000, sale: 0.5 }, 1000)).toBe(300);
		expect(sellPrice({ price: 1000 }, 500)).toBe(300);
		expect(sellPrice({ price: 1000 }, null)).toBe(600);
	});
});

/* -------------------------------- delete --------------------------------- */

describe("delete", () => {
	test("concurrent deletes remove the row once and refuse favourites", async () => {
		const item = await makeItem({ price: 100 });
		const [id] = await grantItems(owner, item._id);
		const results = await settle(
			Array.from({ length: 6 }, () => deleteItem(owner, String(id)))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		const [fav] = await grantItems(owner, item._id);
		await setFavourite(owner, String(fav), true);
		await expect(deleteItem(owner, String(fav))).rejects.toMatchObject({
			code: "FAVOURITE",
		});
	});

	test("a badge or a medal is never deleted, favourited or not", async () => {
		for (const type of ["Badge", "Medal"]) {
			// biome-ignore-start lint/performance/noAwaitInLoops: test steps run one after another
			const item = await makeItem({ price: 100, type });
			const [id] = await grantItems(owner, item._id);
			for (const favourite of [false, true]) {
				await setFavourite(owner, String(id), favourite);
				await expect(deleteItem(owner, String(id))).rejects.toMatchObject({
					code: "NOT_DELETABLE",
				});
			}
			// biome-ignore-end lint/performance/noAwaitInLoops: test steps run one after another
		}
		expect(await InventoryItemModel.countDocuments()).toBe(2);
	});

	test("an awarded title is never deleted, a title without a title key is (#2019)", async () => {
		const title = { price: 0, type: "Player Title" };
		const awarded = await makeItem({ ...title, titleKey: "contributor.5" });
		const plain = await makeItem(title);
		const [kept] = await grantItems(owner, awarded._id);
		const [gone] = await grantItems(owner, plain._id);
		const refused = () =>
			expect(deleteItem(owner, String(kept))).rejects.toMatchObject({
				code: "NOT_DELETABLE",
				message: "Awarded titles can't be deleted.",
			});
		await refused();
		await setFavourite(owner, String(kept), true);
		await refused();
		await deleteItem(owner, String(gone));
		const left = await InventoryItemModel.find().lean();
		expect(left.map((row) => String(row._id))).toEqual([String(kept)]);
	});
});

/* ------------------------------- collection ------------------------------ */

describe("collection slot concurrency", () => {
	test("parallel slots of two copies award XP once", async () => {
		const item = await makeItem({ price: 100, quality: "Rare", type: "Emote" });
		const ids = await grantItems(owner, item._id, 2);
		const results = await settle(
			ids.map((id) => slotIntoCollection(owner, String(id)))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await CollectionSlotModel.countDocuments()).toBe(1);
		expect(await InventoryItemModel.countDocuments()).toBe(1);
	});
});

/* ------------------------------ trading cards ---------------------------- */

describe("craft concurrency", () => {
	test("two parallel crafts with one full set craft once", async () => {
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
		await Promise.all(cards.map((card) => grantItems(owner, card._id)));
		const results = await settle([craftSet(owner, 1), craftSet(owner, 1)]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(
			await InventoryItemModel.countDocuments({
				itemId: { $in: cards.map((c) => c._id) },
			})
		).toBe(0);
	});
});

/* --------------------------------- awards -------------------------------- */

describe("held items go to the winner", () => {
	test("awardHeldItems puts the pot into the winner's inventory", async () => {
		const item = await makeItem({ price: 100 });
		const [id] = await grantItems(owner, item._id);
		const ref = holdRef("Jackpot");
		const winner: Owner = {
			steamId: "76561197960265733",
			userId: new mongoose.Types.ObjectId(),
		};
		const [held] = await stake([String(id)], ref);
		const won = await withTransaction((session) =>
			awardHeldItems(ref, winner, session)
		);
		expect(won).toHaveLength(1);
		const rows = await InventoryItemModel.find().lean();
		expect(rows.map((row) => String(row._id))).toEqual(won);
		expect(String(rows[0]?.userId)).toBe(String(winner.userId));
		expect(rows[0]?.steamId).toBe(winner.steamId);
		expect(await BankItemModel.findById(held?.id).lean()).toMatchObject({
			deleted: true,
			locked: false,
		});
		// A second award of the same round hands out nothing.
		expect(
			await withTransaction((session) => awardHeldItems(ref, winner, session))
		).toEqual([]);
		expect(await InventoryItemModel.countDocuments()).toBe(1);
	});
});

/* -------------------------------- titanium ------------------------------- */

describe("titanium grant", () => {
	test("creates the variant once, notifies, and writes the staff log", async () => {
		const base = await makeItem({ name: "Crown", price: 900, type: "Badge" });
		const staff = {
			name: "Mod",
			steamId: "76561197960265735",
			userId: new mongoose.Types.ObjectId(),
		};
		const results = await settle([
			grantTitanium(staff, owner, base._id),
			grantTitanium(staff, owner, base._id),
		]);
		expect(results.every((r) => r.status === "fulfilled")).toBe(true);
		expect(
			await StoreItemModel.countDocuments({
				name: "Crown",
				quality: "Titanium",
			})
		).toBe(1);
		expect(await InventoryItemModel.countDocuments()).toBe(2);
		expect(await NotificationModel.countDocuments()).toBe(2);
		const logs = await ServerLogModel.find().lean();
		expect(logs).toHaveLength(2);
		expect(logs[0]?.message).toContain(
			`granted "${owner.steamId}" a Titanium Crown`
		);
		expect(await ActivityModel.countDocuments()).toBe(0);
	});
});
