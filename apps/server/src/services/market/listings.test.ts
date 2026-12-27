// Black market listings: the price cap and favourite lock, parallel buyers,
// balance limits, own listings and removal, and a retried purchase.
// Requires the local replica set: bun test apps/server/src/services/market
import { describe, expect, test } from "bun:test";
import {
	InventoryItemModel,
	LedgerEntryModel,
	MarketListingModel,
	NotificationModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import { loadItemViews, MarketError } from "./common";
import {
	buyListing,
	createListing,
	listingOverview,
	removeListing,
} from "./listings";
import {
	balanceOf,
	codeOf,
	giveItem,
	giveWeapon,
	makeItem,
	makeTrader,
	setupMarketDatabase,
} from "./market.fixtures";
import { marketShelves } from "./shelves";

setupMarketDatabase();

describe("marketplace listings", () => {
	test("enforces the 2× shop price cap and favourite lock", async () => {
		const seller = await makeTrader("seller");
		const item = await makeItem(1000);
		const inv = await giveItem(seller, item._id);
		await expect(createListing(seller, inv._id, 2001)).rejects.toMatchObject({
			code: "PRICE_TOO_HIGH",
		});
		await expect(createListing(seller, inv._id, 0)).rejects.toMatchObject({
			code: "INVALID_PRICE",
		});
		const fav = await InventoryItemModel.create({
			favourite: true,
			itemId: item._id,
			userId: seller.userId,
		});
		await expect(createListing(seller, fav._id, 500)).rejects.toMatchObject({
			code: "FAVOURITE",
		});
		const ok = await createListing(seller, inv._id, 2000);
		expect(ok.message).toContain("Rare Cool Hat");
		expect(await InventoryItemModel.exists({ _id: inv._id })).toBeNull();
		const overview = await listingOverview();
		expect(overview).toHaveLength(1);
		expect(overview[0]?.minPrice).toBe(2000);
	});

	test("an item priced in gems is capped at the gem rate, and so are its variants (#233)", async () => {
		const seller = await makeTrader("seller");
		const gems = { currency: "gems", currencyPrice: 20, price: 0 } as const;
		const item = await StoreItemModel.create({
			...gems,
			name: "Gem Hat",
			quality: "Rare",
		});
		const crafted = await StoreItemModel.create({
			name: "Gem Hat",
			parentId: item._id,
			price: 0,
			quality: "Holy",
		});
		const titanium = await StoreItemModel.create({
			name: "Gem Hat",
			price: 0,
			quality: "Titanium",
		});
		for (const { _id } of [item, crafted, titanium]) {
			// biome-ignore lint/performance/noAwaitInLoops: one listing at a time
			const inv = await giveItem(seller, _id);
			// 20 gems are worth $6.00, so the cap is $12.00.
			await expect(createListing(seller, inv._id, 1201)).rejects.toMatchObject({
				code: "PRICE_TOO_HIGH",
			});
			expect((await createListing(seller, inv._id, 1200)).price).toBe(1200);
		}
		const views = await loadItemViews([item._id, crafted._id]);
		expect(views.get(String(item._id))).toMatchObject({
			price: 0,
			shopValue: 600,
		});
		expect(views.get(String(crafted._id))?.shopValue).toBeUndefined();
	});

	test("items without a shop price have no cap", async () => {
		const seller = await makeTrader("seller");
		const item = await makeItem(0);
		const inv = await giveItem(seller, item._id);
		const ok = await createListing(seller, inv._id, 1_000_000);
		expect(ok.price).toBe(1_000_000);
	});

	test("a custom weapon sells with its own stats, a broken one does not (#1718)", async () => {
		const seller = await makeTrader("seller");
		const buyer = await makeTrader("buyer", { credits: 5000 });
		const item = await makeItem(0, "Giant Heavy's Minigun");
		const broken = await giveWeapon(seller, item._id, { broken: true });
		await expect(createListing(seller, broken._id, 500)).rejects.toMatchObject({
			code: "ITEM_BROKEN",
		});
		const weapon = await giveWeapon(seller, item._id);
		const listing = await createListing(seller, weapon._id, 500);
		await buyListing(buyer, listing.id);
		const [bought] = await InventoryItemModel.find({
			userId: buyer.userId,
		}).lean();
		expect(bought?.weapon).toMatchObject({
			attrs: [{ id: 2, value: 1.5 }],
			title: "Giant Heavy's Minigun",
		});
	});

	test("parallel buyers: exactly one gets the item, seller paid once", async () => {
		const seller = await makeTrader("seller");
		const item = await makeItem(1000);
		const inv = await giveItem(seller, item._id);
		const listing = await createListing(seller, inv._id, 1500);
		const buyers = await Promise.all(
			Array.from({ length: 8 }, (_, i) =>
				makeTrader(`buyer${i}`, { credits: 5000 })
			)
		);
		const results = await Promise.allSettled(
			buyers.map((b) => buyListing(b, listing.id))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect((await balanceOf(seller)).credits).toBe(1500);
		const owned = await InventoryItemModel.find({ itemId: item._id }).lean();
		expect(owned).toHaveLength(1);
		const spent = await Promise.all(buyers.map(balanceOf));
		expect(spent.filter((b) => b.credits === 3500)).toHaveLength(1);
		expect(spent.filter((b) => b.credits === 5000)).toHaveLength(7);
		expect(
			await NotificationModel.countDocuments({ recipientId: seller.userId })
		).toBe(1);
	});

	test("buyer with balance for one: N parallel purchases → exactly one succeeds", async () => {
		const seller = await makeTrader("seller");
		const buyer = await makeTrader("buyer", { credits: 1000 });
		const item = await makeItem(0);
		// 6 listings: one shelf more than the 5 every stall starts with.
		await ProfileModel.updateOne({ userId: seller.userId }, { maxSlots: 100 });
		const listingIds: string[] = [];
		for (let i = 0; i < 6; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: setup
			const inv = await giveItem(seller, item._id);
			listingIds.push((await createListing(seller, inv._id, 1000)).id);
		}
		const results = await Promise.allSettled(
			listingIds.map((id) => buyListing(buyer, id))
		);
		const ok = results.filter((r) => r.status === "fulfilled");
		expect(ok).toHaveLength(1);
		const failed = results.filter((r) => r.status === "rejected");
		for (const f of failed) {
			expect(codeOf((f as PromiseRejectedResult).reason)).toBe(
				"INSUFFICIENT_FUNDS"
			);
		}
		expect((await balanceOf(buyer)).credits).toBe(0);
		expect((await balanceOf(seller)).credits).toBe(1000);
		expect(await MarketListingModel.countDocuments({ status: "active" })).toBe(
			5
		);
		const ledger = await LedgerEntryModel.find({ userId: buyer.userId }).lean();
		expect(ledger).toHaveLength(1);
	});

	test("cannot buy own listing; only the seller can remove it", async () => {
		const seller = await makeTrader("seller", { credits: 9999 });
		const thief = await makeTrader("thief");
		const item = await makeItem(1000);
		const inv = await giveItem(seller, item._id);
		const listing = await createListing(seller, inv._id, 1000);
		await expect(buyListing(seller, listing.id)).rejects.toMatchObject({
			code: "OWN_LISTING",
		});
		await expect(removeListing(thief, listing.id)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		await removeListing(seller, listing.id);
		expect(
			await InventoryItemModel.countDocuments({ userId: seller.userId })
		).toBe(1);
		await expect(removeListing(seller, listing.id)).rejects.toBeInstanceOf(
			MarketError
		);
	});

	test("a listing that ended while its page was open says what happened (#2963)", async () => {
		const seller = await makeTrader("seller");
		const buyer = await makeTrader("buyer", { credits: 5000 });
		const thief = await makeTrader("thief");
		const item = await makeItem(1000);
		const first = await giveItem(seller, item._id);
		const removed = await createListing(seller, first._id, 1000);
		await removeListing(seller, removed.id);
		// Nobody bought it, so the buyer is not told that somebody did.
		await expect(buyListing(buyer, removed.id)).rejects.toMatchObject({
			code: "SOLD",
			message:
				"This listing is gone: someone else bought it, or the seller removed it.",
		});
		expect((await balanceOf(buyer)).credits).toBe(5000);
		const second = await giveItem(seller, item._id);
		const sold = await createListing(seller, second._id, 1000);
		await buyListing(buyer, sold.id);
		await expect(removeListing(seller, sold.id)).rejects.toMatchObject({
			code: "SOLD",
		});
		// Only its seller learns that it sold.
		await expect(removeListing(thief, sold.id)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
	});

	test("a sale and a removal at once: one of them wins, the item stays one", async () => {
		const seller = await makeTrader("seller");
		const buyer = await makeTrader("buyer", { credits: 5000 });
		const item = await makeItem(1000);
		const inv = await giveItem(seller, item._id);
		const listing = await createListing(seller, inv._id, 1000);
		const [bought, removed] = await Promise.allSettled([
			buyListing(buyer, listing.id),
			removeListing(seller, listing.id),
		]);
		expect(bought.status === removed.status).toBe(false);
		const sold = bought.status === "fulfilled";
		const [copy, ...others] = await InventoryItemModel.find({
			itemId: item._id,
		}).lean();
		expect(others).toHaveLength(0);
		expect(String(copy?.userId)).toBe(
			String(sold ? buyer.userId : seller.userId)
		);
		expect((await balanceOf(buyer)).credits).toBe(sold ? 4000 : 5000);
		expect((await balanceOf(seller)).credits).toBe(sold ? 1000 : 0);
	});
});

describe("retries of the caller's own completed action (chaos-01)", () => {
	test("buying a listing the caller just bought reports the purchase, not SOLD", async () => {
		const seller = await makeTrader("seller");
		const buyer = await makeTrader("buyer", { credits: 5000 });
		const other = await makeTrader("other", { credits: 5000 });
		const item = await makeItem(1000);
		const inv = await giveItem(seller, item._id);
		const listing = await createListing(seller, inv._id, 1500);
		const first = await buyListing(buyer, listing.id);
		const again = await buyListing(buyer, listing.id);
		expect(again).toEqual(first);
		expect((await balanceOf(buyer)).credits).toBe(3500);
		expect((await balanceOf(seller)).credits).toBe(1500);
		await expect(buyListing(other, listing.id)).rejects.toMatchObject({
			code: "SOLD",
		});
	});
});

describe("market stall shelves", () => {
	test("5 shelves to start: the 6th listing is refused and the item stays", async () => {
		const seller = await makeTrader("seller");
		const item = await makeItem(0);
		const listed: string[] = [];
		for (let i = 0; i < 5; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: setup
			const inv = await giveItem(seller, item._id);
			listed.push((await createListing(seller, inv._id, 100)).id);
		}
		const sixth = await giveItem(seller, item._id);
		await expect(createListing(seller, sixth._id, 100)).rejects.toMatchObject({
			code: "SHELVES_FULL",
		});
		expect(await InventoryItemModel.exists({ _id: sixth._id })).not.toBeNull();
		expect(await marketShelves(seller.userId)).toMatchObject({
			total: 5,
			used: 5,
		});
		// Removing a listing frees its shelf.
		await removeListing(seller, listed[0] as string);
		await createListing(seller, sixth._id, 100);
		expect(
			await MarketListingModel.countDocuments({
				sellerId: seller.userId,
				status: "active",
			})
		).toBe(5);
	});

	test("old backpack slots count: every 100 is one more shelf, up to 30", async () => {
		const seller = await makeTrader("seller");
		await ProfileModel.updateOne({ userId: seller.userId }, { maxSlots: 250 });
		expect((await marketShelves(seller.userId)).total).toBe(7);
		await ProfileModel.updateOne(
			{ userId: seller.userId },
			{ maxSlots: 29_900 }
		);
		expect((await marketShelves(seller.userId)).total).toBe(30);
	});

	test("listings at the same moment never take more shelves than there are", async () => {
		const seller = await makeTrader("seller");
		const item = await makeItem(0);
		const invs = await Promise.all(
			Array.from({ length: 8 }, () => giveItem(seller, item._id))
		);
		const results = await Promise.allSettled(
			invs.map((inv) => createListing(seller, inv._id, 100))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
		for (const r of results) {
			if (r.status === "rejected") {
				expect(codeOf(r.reason)).toBe("SHELVES_FULL");
			}
		}
		expect(
			await MarketListingModel.countDocuments({
				sellerId: seller.userId,
				status: "active",
			})
		).toBe(5);
	});
});
