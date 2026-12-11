// Wash-trade guard and the Flair gate: what does not count toward the price
// history, and what may never go through the Marketplace at all.
import { describe, expect, test } from "bun:test";
import { MarketBuyOrderModel, MarketSaleModel, mongoose } from "@hype/db";

import { clearCache } from "../stats/cache";
import { sellToBuyOrder } from "./buy-order-fill";
import { placeBuyOrder } from "./buy-orders";
import type { Actor } from "./common";
import {
	copiesOf,
	creditsOf,
	giveItem,
	makeItem,
	makeUser,
	setupMarketDb,
} from "./exchange-test-helpers";
import { tradeForListing } from "./listing-trade";
import { buyListing, createListing } from "./listings";
import { DAY_MS, HOUR_MS } from "./price-math";
import { itemHistory, itemSummary, recentSales } from "./sales";
import { rollupDailyBuckets } from "./sales-rollup";
import { isFlairLocked } from "./tradable";

setupMarketDb();

const oid = () => new mongoose.Types.ObjectId();

/** `seller` lists a fresh copy of the item and `buyer` buys it. */
async function sell(
	seller: Actor,
	buyer: Actor,
	itemId: mongoose.Types.ObjectId,
	price: number
) {
	const inv = await giveItem(seller, itemId);
	const { id } = await createListing(seller, inv._id, price);
	await buyListing(buyer, id);
	return MarketSaleModel.findOne({ listingId: id }).lean();
}

describe("sales that do not count toward prices", () => {
	test("the same two accounts again within 7 days, in either direction", async () => {
		const a = await makeUser("a", 50_000);
		const b = await makeUser("b", 50_000);
		const c = await makeUser("c", 50_000);
		const item = await makeItem(1000);
		const other = await makeItem(1000);
		expect((await sell(a, b, item._id, 500))?.excluded).toBeUndefined();
		// Again, the other way round, and with another item: all left out.
		expect((await sell(a, b, item._id, 1900))?.excluded).toBe("repeat_pair");
		expect((await sell(b, a, item._id, 1900))?.excluded).toBe("repeat_pair");
		expect((await sell(b, a, other._id, 700))?.excluded).toBe("repeat_pair");
		// A third account is a new pair.
		expect((await sell(a, c, item._id, 700))?.excluded).toBeUndefined();
		clearCache();
		expect(await itemSummary(String(item._id))).toMatchObject({
			median24h: 600,
			volume24h: 2,
		});
		const { points } = await itemHistory(String(item._id), "7d");
		expect(points.reduce((sum, p) => sum + p.volume, 0)).toBe(2);
		expect(Math.max(...points.map((p) => p.high))).toBe(700);
		expect(Math.min(...points.map((p) => p.low))).toBe(500);
		// Still listed among the recent sales, marked as not counted.
		const recent = await recentSales(String(item._id));
		expect(recent).toHaveLength(4);
		expect(recent.filter((s) => !s.counted).map((s) => s.price)).toEqual([
			1900, 1900,
		]);
		// The money moved all the same: only the price figures leave it out.
		expect(
			(await creditsOf(a)) + (await creditsOf(b)) + (await creditsOf(c))
		).toBe(150_000);
	});

	test("after 7 days the same two accounts count again", async () => {
		const a = await makeUser("a", 50_000);
		const b = await makeUser("b", 50_000);
		const item = await makeItem(1000);
		const first = await sell(a, b, item._id, 500);
		await MarketSaleModel.updateOne(
			{ _id: first?._id },
			{ $set: { soldAt: new Date(Date.now() - 8 * DAY_MS) } }
		);
		expect((await sell(a, b, item._id, 520))?.excluded).toBeUndefined();
	});

	test("a price under 1% of the 30-day median", async () => {
		const item = await makeItem(100_000);
		const now = Date.now();
		// The usual price is around $500.
		await MarketSaleModel.create(
			[49_000, 50_000, 51_000].map((price, n) => ({
				buyerId: oid(),
				itemId: item._id,
				price,
				sellerId: oid(),
				soldAt: new Date(now - (n + 2) * DAY_MS),
				source: "listing" as const,
			}))
		);
		const seller = await makeUser("seller", 0);
		const friend = await makeUser("friend", 100_000);
		const stranger = await makeUser("stranger", 100_000);
		// $4.99 is under 1% of $500.00; $5.00 is exactly 1% and counts.
		expect((await sell(seller, friend, item._id, 499))?.excluded).toBe(
			"outlier"
		);
		expect(
			(await sell(seller, stranger, item._id, 500))?.excluded
		).toBeUndefined();
		clearCache();
		const summary = await itemSummary(String(item._id));
		expect(summary.volume24h).toBe(1);
		expect(summary.median24h).toBe(500);
		// The daily roll-up leaves the outlier out too.
		await MarketSaleModel.updateMany(
			{ price: { $lte: 500 } },
			{ $set: { soldAt: new Date(now - 3 * DAY_MS + HOUR_MS) } }
		);
		await rollupDailyBuckets(new Date(), {
			since: new Date(now - 5 * DAY_MS),
		});
		clearCache();
		const all = await itemHistory(String(item._id), "all");
		expect(all.points.reduce((sum, p) => sum + p.volume, 0)).toBe(4);
		expect(Math.min(...all.points.map((p) => p.low))).toBe(500);
	});

	test("a sale into a buy order is checked the same way", async () => {
		const buyer = await makeUser("buyer", 50_000);
		const seller = await makeUser("seller");
		const item = await makeItem(1000);
		await placeBuyOrder(buyer, {
			itemId: item._id,
			priceCents: 800,
			quantity: 2,
		});
		const [one, two] = await Promise.all([
			giveItem(seller, item._id),
			giveItem(seller, item._id),
		]);
		await sellToBuyOrder(seller, one._id, 800);
		await sellToBuyOrder(seller, two._id, 800);
		const sales = await MarketSaleModel.find({}).sort({ _id: 1 }).lean();
		expect(sales.map((s) => s.excluded)).toEqual([undefined, "repeat_pair"]);
		expect(await creditsOf(seller)).toBe(1600);
	});
});

describe("Flair never reaches the Marketplace", () => {
	test("earned and season Flair: no listing, no want, no swap, no order, no sale", async () => {
		const owner = await makeUser("owner", 5000);
		const other = await makeUser("other", 5000);
		const season = await makeItem(500, { function: "flair:hat-santa" });
		const earned = await makeItem(500, { type: "Flair" });
		const hat = await makeItem(1000);
		expect(isFlairLocked({ function: "flair:hat-santa" })).toBe(true);
		expect(isFlairLocked({ type: "Flair" })).toBe(true);
		expect(isFlairLocked({ function: "Chest", type: "Hat" })).toBe(false);
		for (const flair of [season, earned]) {
			// biome-ignore lint/performance/noAwaitInLoops: two items, in order
			const copy = await giveItem(owner, flair._id);
			await expect(createListing(owner, copy._id, 300)).rejects.toMatchObject({
				code: "NOT_TRADABLE",
			});
			const mine = await giveItem(owner, hat._id);
			await expect(
				createListing(owner, mine._id, 0, [
					{ itemId: String(flair._id), quantity: 1 },
				])
			).rejects.toMatchObject({ code: "NOT_TRADABLE" });
			await expect(
				placeBuyOrder(other, {
					itemId: flair._id,
					priceCents: 300,
					quantity: 1,
				})
			).rejects.toMatchObject({ code: "NOT_TRADABLE" });
			// An order that exists from before the rule is not sold into.
			await MarketBuyOrderModel.create({
				expiresAt: new Date(Date.now() + DAY_MS),
				itemId: flair._id,
				price: 300,
				quantity: 1,
				remaining: 1,
				userId: other.userId,
			});
			await expect(sellToBuyOrder(owner, copy._id, 300)).rejects.toMatchObject({
				code: "NOT_TRADABLE",
			});
			expect(await copiesOf(owner, flair._id)).toBe(1);
		}
		expect(await creditsOf(owner)).toBe(5000);
		expect(await creditsOf(other)).toBe(5000);
		expect(await MarketSaleModel.countDocuments({})).toBe(0);
	});

	test("an item that became Flair after it was asked for is not swapped", async () => {
		const seller = await makeUser("seller");
		const buyer = await makeUser("buyer", 5000);
		const hat = await makeItem(1000);
		const key = await makeItem(300);
		const listed = await giveItem(seller, hat._id);
		const { id } = await createListing(seller, listed._id, 0, [
			{ itemId: String(key._id), quantity: 1 },
		]);
		await giveItem(buyer, key._id);
		// The wanted item is checked again at the moment of the swap.
		await mongoose
			.model("StoreItem")
			.updateOne({ _id: key._id }, { $set: { function: "flair:hat-santa" } });
		await expect(tradeForListing(buyer, id)).rejects.toMatchObject({
			code: "NOT_TRADABLE",
		});
		expect(await copiesOf(buyer, key._id)).toBe(1);
		expect(await copiesOf(buyer, hat._id)).toBe(0);
	});
});
