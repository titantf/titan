// Sales history: the sale row is written with the purchase, the backfill is
// idempotent, and the summary and chart read prepared sales correctly.
import { describe, expect, test } from "bun:test";
import {
	LedgerEntryModel,
	MarketDailyBucketModel,
	MarketListingModel,
	MarketSaleModel,
	mongoose,
} from "@hype/db";

import { clearCache } from "../stats/cache";
import {
	creditsEverywhere,
	creditsOf,
	giveItem,
	makeItem,
	makeUser,
	setupMarketDb,
} from "./exchange-test-helpers";
import { buyListing, createListing, removeListing } from "./listings";
import { DAY_MS, HOUR_MS, startOfUtcDay } from "./price-math";
import { itemHistory, itemSummary, mySales, recentSales } from "./sales";
import { backfillSales, rollupDailyBuckets } from "./sales-rollup";

setupMarketDb();

const oid = () => new mongoose.Types.ObjectId();

function saleAt(
	itemId: mongoose.Types.ObjectId,
	at: number,
	price: number,
	source: "listing" | "buy_order" | "item_trade" = "listing"
) {
	return {
		buyerId: oid(),
		itemId,
		price,
		sellerId: oid(),
		soldAt: new Date(at),
		source,
	};
}

describe("a sale is recorded with the purchase", () => {
	test("buying a listing writes one MarketSale and the same two ledger rows", async () => {
		const seller = await makeUser("seller");
		const buyer = await makeUser("buyer", 5000);
		const item = await makeItem(1000);
		const inv = await giveItem(seller, item._id);
		const { id } = await createListing(seller, inv._id, 750);
		const before = await creditsEverywhere();
		await buyListing(buyer, id);

		const sales = await MarketSaleModel.find({}).lean();
		expect(sales).toHaveLength(1);
		expect(sales[0]).toMatchObject({
			fee: 0,
			price: 750,
			source: "listing",
		});
		expect(String(sales[0]?.listingId)).toBe(id);
		expect(String(sales[0]?.itemId)).toBe(String(item._id));
		expect(String(sales[0]?.buyerId)).toBe(String(buyer.userId));
		expect(String(sales[0]?.sellerId)).toBe(String(seller.userId));
		const listing = await MarketListingModel.findById(id).lean();
		expect(sales[0]?.soldAt.getTime()).toBe(listing?.closedAt?.getTime());

		expect(await creditsOf(buyer)).toBe(4250);
		expect(await creditsOf(seller)).toBe(750);
		expect(await creditsEverywhere()).toBe(before);
		const ledger = await LedgerEntryModel.find({ refId: id })
			.sort({ delta: 1 })
			.lean();
		expect(ledger.map((l) => [l.delta, l.reason, l.refType])).toEqual([
			[-750, "market.listing.buy", "MarketListing"],
			[750, "market.listing.buy", "MarketListing"],
		]);
		expect(ledger[0]?.meta).toEqual({ to: String(seller.userId) });
		expect(ledger[1]?.meta).toEqual({ from: String(buyer.userId) });
	});

	test("a buy that fails writes no sale and leaves the listing active", async () => {
		const seller = await makeUser("seller");
		const poor = await makeUser("poor", 100);
		const item = await makeItem(1000);
		const inv = await giveItem(seller, item._id);
		const { id } = await createListing(seller, inv._id, 750);
		await expect(buyListing(poor, id)).rejects.toMatchObject({
			code: "INSUFFICIENT_FUNDS",
		});
		expect(await MarketSaleModel.countDocuments({})).toBe(0);
		expect((await MarketListingModel.findById(id).lean())?.status).toBe(
			"active"
		);
		expect(await creditsOf(poor)).toBe(100);
	});

	test("two buyers of one listing: one sale", async () => {
		const seller = await makeUser("seller");
		const buyers = await Promise.all(
			[0, 1, 2, 3].map((n) => makeUser(`buyer-${n}`, 5000))
		);
		const item = await makeItem(1000);
		const inv = await giveItem(seller, item._id);
		const { id } = await createListing(seller, inv._id, 500);
		const results = await Promise.allSettled(
			buyers.map((b) => buyListing(b, id))
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(await MarketSaleModel.countDocuments({})).toBe(1);
		expect(await creditsOf(seller)).toBe(500);
	});

	test("listing and unlisting keeps the shop price paid (buy-back cap)", async () => {
		const seller = await makeUser("seller");
		const item = await makeItem(1000);
		const inv = await giveItem(seller, item._id, { paidPrice: 400 });
		const { id } = await createListing(seller, inv._id, 900);
		await removeListing(seller, id);
		const back = await mongoose
			.model("InventoryItem")
			.findOne({ userId: seller.userId })
			.lean<{ paidPrice?: number }>();
		expect(back?.paidPrice).toBe(400);
	});
});

describe("backfill of sold listings", () => {
	test("creates one sale per sold listing and nothing on a second run", async () => {
		const item = await makeItem(1000);
		const closedAt = new Date(Date.now() - 3 * DAY_MS);
		await MarketListingModel.create([
			{
				buyerId: oid(),
				closedAt,
				itemId: item._id,
				price: 420,
				sellerId: oid(),
				status: "sold",
			},
			{
				buyerId: oid(),
				itemId: item._id,
				price: 510,
				sellerId: oid(),
				status: "sold",
			},
			{ itemId: item._id, price: 600, sellerId: oid(), status: "active" },
			{
				closedAt,
				itemId: item._id,
				price: 700,
				sellerId: oid(),
				status: "removed",
			},
		]);
		const first = await backfillSales();
		expect(first).toMatchObject({ created: 2, scanned: 2 });
		const second = await backfillSales();
		expect(second.created).toBe(0);
		const sales = await MarketSaleModel.find({}).sort({ price: 1 }).lean();
		expect(sales.map((s) => s.price)).toEqual([420, 510]);
		expect(sales[0]?.soldAt.getTime()).toBe(closedAt.getTime());
		// Every backfilled row is flagged: it was rebuilt, not recorded.
		expect(sales.map((s) => s.approximate)).toEqual([true, true]);
		// It moved no credits.
		expect(await LedgerEntryModel.countDocuments({})).toBe(0);
		// The finished day was rolled into a bucket.
		expect(
			await MarketDailyBucketModel.countDocuments({ itemId: item._id })
		).toBeGreaterThanOrEqual(1);
	});

	test("two runs at once and a listing that already has its sale", async () => {
		const seller = await makeUser("seller");
		const buyer = await makeUser("buyer", 5000);
		const item = await makeItem(1000);
		const inv = await giveItem(seller, item._id);
		const { id } = await createListing(seller, inv._id, 300);
		await buyListing(buyer, id);
		await MarketListingModel.create(
			Array.from({ length: 30 }, (_, n) => ({
				buyerId: oid(),
				closedAt: new Date(Date.now() - n * HOUR_MS),
				itemId: item._id,
				price: 100 + n,
				sellerId: oid(),
				status: "sold" as const,
			}))
		);
		await Promise.all([backfillSales(), backfillSales()]);
		expect(await MarketSaleModel.countDocuments({})).toBe(31);
		expect(await MarketSaleModel.countDocuments({ listingId: id })).toBe(1);
	});
});

describe("summary and history on prepared sales", () => {
	test("summary: medians, volume, weekly change, lowest listing", async () => {
		const item = await makeItem(1000);
		const now = Date.now();
		await MarketSaleModel.create([
			saleAt(item._id, now - HOUR_MS, 600),
			saleAt(item._id, now - 2 * HOUR_MS, 400, "buy_order"),
			saleAt(item._id, now - 3 * DAY_MS, 500),
			saleAt(item._id, now - 10 * DAY_MS, 250),
			// An item trade has no credit price and counts in nothing.
			saleAt(item._id, now - HOUR_MS, 0, "item_trade"),
		]);
		await MarketListingModel.create([
			{ itemId: item._id, price: 880, sellerId: oid() },
			{ itemId: item._id, price: 640, sellerId: oid() },
			{ forItems: true, itemId: item._id, price: 0, sellerId: oid() },
		]);
		expect(await itemSummary(String(item._id))).toEqual({
			change7dPct: 100,
			lowestListing: 640,
			median7d: 500,
			median24h: 500,
			orderCount: 0,
			ordersWanted: 0,
			topOrder: null,
			volume7d: 3,
			volume24h: 2,
		});
	});

	test("no sales at all", async () => {
		const item = await makeItem(1000);
		expect(await itemSummary(String(item._id))).toMatchObject({
			change7dPct: null,
			lowestListing: null,
			median24h: null,
			volume24h: 0,
		});
		expect((await itemHistory(String(item._id), "7d")).points).toEqual([]);
		expect((await itemHistory(String(item._id), "all")).points).toEqual([]);
		expect(await recentSales(String(item._id))).toEqual([]);
	});

	test("7 days: hourly buckets in UTC, oldest first", async () => {
		const item = await makeItem(1000);
		const hour = Math.floor(Date.now() / HOUR_MS) * HOUR_MS - 5 * HOUR_MS;
		await MarketSaleModel.create([
			saleAt(item._id, hour + 60_000, 300),
			saleAt(item._id, hour + 59 * 60_000, 500),
			saleAt(item._id, hour + HOUR_MS, 900),
			saleAt(item._id, hour - 8 * DAY_MS, 100),
			saleAt(item._id, hour + 120_000, 0, "item_trade"),
		]);
		const history = await itemHistory(String(item._id), "7d");
		expect(history.bucket).toBe("hour");
		expect(history.points).toEqual([
			{
				high: 500,
				low: 300,
				median: 400,
				t: new Date(hour).toISOString(),
				volume: 2,
			},
			{
				high: 900,
				low: 900,
				median: 900,
				t: new Date(hour + HOUR_MS).toISOString(),
				volume: 1,
			},
		]);
	});

	test("30 days and all: rolled UTC days plus live days, no double count", async () => {
		const item = await makeItem(1000);
		const today = startOfUtcDay(Date.now());
		await MarketSaleModel.create([
			saleAt(item._id, today - 40 * DAY_MS + HOUR_MS, 100),
			saleAt(item._id, today - 5 * DAY_MS + HOUR_MS, 200),
			saleAt(item._id, today - 5 * DAY_MS + 2 * HOUR_MS, 400),
			saleAt(item._id, today - 5 * DAY_MS + 3 * HOUR_MS, 0, "item_trade"),
			saleAt(item._id, today - DAY_MS + HOUR_MS, 700),
			saleAt(item._id, today + 1, 800),
		]);
		const rolled = await rollupDailyBuckets(new Date());
		// Three finished days have credit sales; today is never rolled.
		expect(rolled.buckets).toBe(3);
		await rollupDailyBuckets(new Date());
		expect(await MarketDailyBucketModel.countDocuments({})).toBe(3);
		clearCache();

		const month = await itemHistory(String(item._id), "30d");
		expect(month.bucket).toBe("day");
		expect(
			month.points.map((p) => [p.t, p.median, p.low, p.high, p.volume])
		).toEqual([
			[new Date(today - 5 * DAY_MS).toISOString(), 300, 200, 400, 2],
			[new Date(today - DAY_MS).toISOString(), 700, 700, 700, 1],
			[new Date(today).toISOString(), 800, 800, 800, 1],
		]);
		const all = await itemHistory(String(item._id), "all");
		expect(all.points.map((p) => p.median)).toEqual([100, 300, 700, 800]);
	});

	test("public sales carry no names; own history is per side", async () => {
		const seller = await makeUser("seller");
		const buyer = await makeUser("buyer", 5000);
		const item = await makeItem(1000);
		const inv = await giveItem(seller, item._id);
		const { id } = await createListing(seller, inv._id, 300);
		await buyListing(buyer, id);
		const [sale] = await recentSales(String(item._id));
		expect(Object.keys(sale ?? {}).sort()).toEqual([
			"approximate",
			"counted",
			"forItems",
			"id",
			"price",
			"soldAt",
			"viaBuyOrder",
		]);
		expect((await mySales(buyer.userId, "bought")).items).toHaveLength(1);
		expect((await mySales(buyer.userId, "sold")).items).toHaveLength(0);
		expect((await mySales(seller.userId, "sold")).items[0]).toMatchObject({
			price: 300,
			side: "sold",
		});
	});
});
