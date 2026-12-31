// Bundles: items taken from the inventory, parallel buys, all or nothing,
// the picker, who sees the items, cancel by the seller and cancel racing buys.
// The paused ones are in mysterybox-show.test.ts.
// Requires the local replica set: bun test apps/server/src/services/market
import { describe, expect, test } from "bun:test";
import { MYSTERYBOX_PREVIEW_ITEMS } from "@hype/contracts/market-limits";
import {
	BankItemModel,
	InventoryItemModel,
	ItemHistoryModel,
	LoadoutSlotModel,
	MysteryboxItemModel,
	MysteryboxModel,
} from "@hype/db";

import type { Actor } from "./common";
import {
	balanceOf,
	giveStakeItems,
	giveWeapon,
	makeItem,
	makeTrader,
	setupMarketDatabase,
} from "./market.fixtures";
import { getMysterybox, listMysteryboxes } from "./mysterybox-list";
import {
	buyMysterybox,
	cancelMysterybox,
	createMysterybox,
	stakeItemsForBox,
} from "./mysteryboxes";

setupMarketDatabase();

/** The held copies a box stores (BankItem row ids). */
const heldIdsOf = async (boxId: string) =>
	(await MysteryboxItemModel.find({ boxId }).lean()).map((r) =>
		String(r.bankItemId)
	);

describe("bundles", () => {
	test("create takes inventory items; parallel buys sell once into the buyer's inventory", async () => {
		const seller = await makeTrader("creator");
		const item = await makeItem(1000);
		const ids = await giveStakeItems(seller, item._id, 3);
		await expect(
			createMysterybox(seller, {
				itemIds: ids,
				message: "",
				name: "Box",
				priceCents: 0,
			})
		).rejects.toMatchObject({ code: "INVALID_PRICE" });
		const box = await createMysterybox(seller, {
			itemIds: [...ids, ids[0] ?? ""],
			message: "good stuff",
			name: "Supreme Box",
			priceCents: 2500,
		});
		expect(box.itemCount).toBe(3);
		expect(
			await InventoryItemModel.countDocuments({ userId: seller.userId })
		).toBe(0);
		const held = await heldIdsOf(box.id);
		expect(
			await BankItemModel.countDocuments({
				_id: { $in: held },
				deleted: false,
				locked: true,
				"lockRef.refType": "Mysterybox",
			})
		).toBe(3);
		// Same items cannot go into a second box.
		await expect(
			createMysterybox(seller, {
				itemIds: ids,
				message: "",
				name: "Again",
				priceCents: 100,
			})
		).rejects.toMatchObject({ code: "ITEM_UNAVAILABLE", status: 409 });

		const buyers = await Promise.all(
			[0, 1, 2, 3].map((i) => makeTrader(`b${i}`, { credits: 3000 }))
		);
		const results = await Promise.allSettled(
			buyers.map((b) => buyMysterybox(b, box.id))
		);
		const ok = results.filter(
			(
				r
			): r is PromiseFulfilledResult<
				Awaited<ReturnType<typeof buyMysterybox>>
			> => r.status === "fulfilled"
		);
		expect(ok).toHaveLength(1);
		expect(ok[0]?.value.items.map((c) => c.id).sort()).toEqual(
			[...held].sort()
		);
		expect((await balanceOf(seller)).credits).toBe(2500);
		const winner = buyers.find((_, i) => results[i]?.status === "fulfilled");
		// The answer names the buyer's own copies, not the held ones (#2058).
		const bought = await InventoryItemModel.find({
			userId: winner?.userId,
		}).lean();
		expect(ok[0]?.value.got.map((c) => c.copyId).sort()).toEqual(
			bought.map((row) => String(row._id)).sort()
		);
		expect(ok[0]?.value.got[0]?.itemId).toBe(String(item._id));
		expect(
			await InventoryItemModel.countDocuments({
				itemId: item._id,
				userId: winner?.userId,
			})
		).toBe(3);
		expect(
			await BankItemModel.countDocuments({ _id: { $in: held }, deleted: true })
		).toBe(3);
		expect(
			await ItemHistoryModel.countDocuments({
				event: "sold",
				fromUserId: seller.userId,
				location: "inventory",
				toUserId: winner?.userId,
			})
		).toBe(3);
		expect((await MysteryboxModel.findById(box.id).lean())?.status).toBe(
			"sold"
		);
	});

	test("an item that is not the seller's any more: 409 and nothing is taken", async () => {
		const seller = await makeTrader("seller");
		const other = await makeTrader("other");
		const item = await makeItem(1000);
		const mine = await giveStakeItems(seller, item._id, 2);
		const theirs = await giveStakeItems(other, item._id, 1);
		await expect(
			createMysterybox(seller, {
				itemIds: [...mine, ...theirs],
				message: "",
				name: "Box",
				priceCents: 500,
			})
		).rejects.toMatchObject({ code: "ITEM_UNAVAILABLE", status: 409 });
		expect(
			await InventoryItemModel.countDocuments({
				_id: { $in: mine },
				userId: seller.userId,
			})
		).toBe(2);
		expect(await BankItemModel.countDocuments({})).toBe(0);
		expect(await MysteryboxModel.countDocuments({})).toBe(0);
		expect(await MysteryboxItemModel.countDocuments({})).toBe(0);
	});

	test("a favourite or a broken weapon: the seller reads why, nothing is taken", async () => {
		const seller = await makeTrader("seller");
		const item = await makeItem(1000);
		const [plain = "", favourite = ""] = await giveStakeItems(
			seller,
			item._id,
			2
		);
		await InventoryItemModel.updateOne(
			{ _id: favourite },
			{ $set: { favourite: true } }
		);
		const broken = await giveWeapon(seller, item._id, { broken: true });
		const pack = (id: string) =>
			createMysterybox(seller, {
				itemIds: [plain, id],
				message: "",
				name: "Box",
				priceCents: 500,
			});
		await expect(pack(favourite)).rejects.toMatchObject({
			code: "FAVOURITE",
			status: 409,
		});
		await expect(pack(String(broken._id))).rejects.toMatchObject({
			code: "ITEM_BROKEN",
			status: 409,
		});
		expect(
			await InventoryItemModel.countDocuments({ userId: seller.userId })
		).toBe(3);
		expect(await MysteryboxModel.countDocuments({})).toBe(0);
	});

	test("the last equipped copy is unequipped when it goes into a box", async () => {
		const seller = await makeTrader("seller");
		const item = await makeItem(1000);
		const [id] = await giveStakeItems(seller, item._id, 1);
		await LoadoutSlotModel.create({
			itemId: item._id,
			preset: 0,
			slot: 10,
			userId: seller.userId,
		});
		await createMysterybox(seller, {
			itemIds: [id ?? ""],
			message: "",
			name: "Box",
			priceCents: 500,
		});
		expect(
			await LoadoutSlotModel.countDocuments({ userId: seller.userId })
		).toBe(0);
	});

	test("the picker offers the caller's inventory rows, by name and search", async () => {
		const seller = await makeTrader("seller");
		const other = await makeTrader("other");
		const hat = await makeItem(1000, "Zebra Hat");
		const cap = await makeItem(1000, "Apple Cap");
		const [hatId = ""] = await giveStakeItems(seller, hat._id, 1);
		const [capId = ""] = await giveStakeItems(seller, cap._id, 1);
		await giveStakeItems(other, hat._id, 1);
		const all = await stakeItemsForBox(seller.userId);
		expect(all.map((s) => s.id)).toEqual([capId, hatId]);
		expect(all[0]?.item.name).toBe("Apple Cap");
		const found = await stakeItemsForBox(seller.userId, "zebra");
		expect(found.map((s) => s.id)).toEqual([hatId]);
		await createMysterybox(seller, {
			itemIds: [hatId],
			message: "",
			name: "Box",
			priceCents: 500,
		});
		expect((await stakeItemsForBox(seller.userId)).map((s) => s.id)).toEqual([
			capId,
		]);
	});
});

describe("a weapon in a bundle that wore down since the buyer saw it", () => {
	/** A bundle with a hat and a weapon, full on the page, now at `durability` of 900. */
	async function wornBundle(durability: number) {
		const seller = await makeTrader("seller");
		const buyer = await makeTrader("buyer", { credits: 1000 });
		const hat = await makeItem(1000, "A Hat");
		const def = await makeItem();
		const [hatId = ""] = await giveStakeItems(seller, hat._id, 1);
		const weapon = await giveWeapon(seller, def._id);
		const { id } = await createMysterybox(seller, {
			itemIds: [hatId, String(weapon._id)],
			message: "",
			name: "Box",
			priceCents: 500,
		});
		const seen = async () =>
			((await getMysterybox(id, buyer.userId)).contents ?? []).flatMap(
				(content) =>
					content.item?.wear
						? [{ id: content.id, percent: content.item.wear.percent }]
						: []
			);
		const before = await seen();
		await BankItemModel.updateOne(
			{ _id: before[0]?.id },
			{ $set: { "weapon.durability": durability } }
		);
		const itemsOfBuyer = () =>
			InventoryItemModel.countDocuments({ userId: buyer.userId });
		return { before, buyer, id, itemsOfBuyer, seen };
	}

	test("far more worn: nothing is sold or paid, until the buyer saw it", async () => {
		const { before, buyer, id, itemsOfBuyer, seen } = await wornBundle(450);
		expect(before.map(({ percent }) => percent)).toEqual([100]);
		await expect(buyMysterybox(buyer, id, before)).rejects.toMatchObject({
			code: "LISTING_CHANGED",
			status: 409,
		});
		expect((await balanceOf(buyer)).credits).toBe(1000);
		expect(await itemsOfBuyer()).toBe(0);
		expect((await MysteryboxModel.findById(id).lean())?.status).toBe("active");
		await buyMysterybox(buyer, id, await seen());
		expect((await balanceOf(buyer)).credits).toBe(500);
		expect(await itemsOfBuyer()).toBe(2);
	});

	test("the wear of normal play, or a page that sends none, does not stop it", async () => {
		const played = await wornBundle(810);
		await buyMysterybox(played.buyer, played.id, played.before);
		expect(await played.itemsOfBuyer()).toBe(2);
		const silent = await wornBundle(450);
		await buyMysterybox(silent.buyer, silent.id);
		expect(await silent.itemsOfBuyer()).toBe(2);
	});
});

describe("who sees the items, and cancel", () => {
	async function boxOf(seller: Actor, count = 2) {
		const item = await makeItem(1000);
		const ids = await giveStakeItems(seller, item._id, count);
		const box = await createMysterybox(seller, {
			itemIds: ids,
			message: "",
			name: "Box",
			priceCents: 500,
		});
		return {
			heldIds: await heldIdsOf(box.id),
			id: box.id,
			inventoryIds: ids,
			itemId: item._id,
		};
	}

	test("everybody sees the items while it is for sale; then the seller and the buyer", async () => {
		const seller = await makeTrader("seller");
		const buyer = await makeTrader("buyer", { credits: 1000 });
		const stranger = await makeTrader("stranger");
		const { heldIds, id } = await boxOf(seller, 10);
		const viewers = [null, stranger.userId, buyer.userId, seller.userId];
		const seen = await Promise.all(
			viewers.map((viewer) => getMysterybox(id, viewer))
		);
		for (const one of seen) {
			expect(one.contentsShown).toBe(true);
			expect(one.contents?.map((c) => c.id).sort()).toEqual(
				[...heldIds].sort()
			);
		}
		const [listed] = (await listMysteryboxes()).items;
		expect(listed?.itemCount).toBe(10);
		expect(listed?.preview).toHaveLength(MYSTERYBOX_PREVIEW_ITEMS);
		expect(listed?.preview).toEqual(
			seen[0]?.contents?.slice(0, MYSTERYBOX_PREVIEW_ITEMS)
		);

		await buyMysterybox(buyer, id);
		const bought = await getMysterybox(id, buyer.userId);
		expect(bought.isBuyer).toBe(true);
		expect(bought.contents).toHaveLength(10);
		expect((await getMysterybox(id, seller.userId)).contents).toHaveLength(10);
		const after = await getMysterybox(id, stranger.userId);
		expect(after.contents).toBeNull();
		expect(after.preview).toEqual([]);
		expect((await getMysterybox(id, null)).contents).toBeNull();
	});

	test("the seller cancels: items back in their inventory; a non-seller gets 404", async () => {
		const seller = await makeTrader("seller");
		const other = await makeTrader("other");
		const { heldIds, id, inventoryIds } = await boxOf(seller);
		await expect(cancelMysterybox(other, id)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		expect((await MysteryboxModel.findById(id).lean())?.status).toBe("active");
		await cancelMysterybox(seller, id);
		// The copies come back under the inventory row ids they had.
		expect(
			await InventoryItemModel.countDocuments({
				_id: { $in: inventoryIds },
				userId: seller.userId,
			})
		).toBe(2);
		const rows = await BankItemModel.find({ _id: { $in: heldIds } }).lean();
		expect(rows.every((r) => r.deleted && !r.locked && !r.lockRef)).toBe(true);
		expect((await MysteryboxModel.findById(id).lean())?.status).toBe(
			"cancelled"
		);
		await expect(cancelMysterybox(seller, id)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		await expect(
			buyMysterybox(await makeTrader("late", { credits: 1000 }), id)
		).rejects.toMatchObject({ code: "SOLD" });
	});

	test("cancel racing buys: exactly one wins; items land in one inventory once", async () => {
		for (let round = 0; round < 4; round += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: independent rounds
			const seller = await makeTrader(`seller${round}`);
			const buyers = await Promise.all(
				[0, 1].map((i) => makeTrader(`buyer${round}-${i}`, { credits: 1000 }))
			);
			const { heldIds, id, itemId } = await boxOf(seller);
			const results = await Promise.allSettled([
				cancelMysterybox(seller, id),
				...buyers.map((b) => buyMysterybox(b, id)),
			]);
			expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
			const box = await MysteryboxModel.findById(id).lean();
			const rows = await BankItemModel.find({ _id: { $in: heldIds } }).lean();
			expect(rows.every((r) => r.deleted && !r.locked)).toBe(true);
			const copies = await InventoryItemModel.find({ itemId }).lean();
			expect(copies).toHaveLength(2);
			const sellerCredits = (await balanceOf(seller)).credits;
			if (box?.status === "cancelled") {
				expect(results[0]?.status).toBe("fulfilled");
				expect(
					copies.every((r) => String(r.userId) === String(seller.userId))
				).toBe(true);
				expect(sellerCredits).toBe(0);
			} else {
				expect(box?.status).toBe("sold");
				expect(
					copies.every((r) => String(r.userId) === String(box?.buyerId))
				).toBe(true);
				expect(sellerCredits).toBe(500);
			}
		}
	});
});
