// Buy orders: cancel exactly once, cancel racing a fill, expiry with refund.
import { describe, expect, test } from "bun:test";
import {
	LedgerEntryModel,
	MarketBuyOrderModel,
	NotificationModel,
	ProfileModel,
} from "@hype/db";

import { sellToBuyOrder } from "./buy-order-fill";
import {
	BUY_ORDER_TTL_MS,
	cancelBuyOrder,
	expireBuyOrders,
	placeBuyOrder,
} from "./buy-orders";
import {
	copiesOf,
	creditsEverywhere,
	creditsOf,
	giveItem,
	makeItem,
	makeUser,
	rejectedCodes,
	setupMarketDb,
} from "./exchange-test-helpers";

setupMarketDb();

describe("cancel and expiry", () => {
	test("cancel gives back what is left, exactly once", async () => {
		const buyer = await makeUser("buyer", 5000);
		const seller = await makeUser("seller");
		const stranger = await makeUser("stranger");
		const item = await makeItem(1000);
		const order = await placeBuyOrder(buyer, {
			itemId: item._id,
			priceCents: 400,
			quantity: 3,
		});
		const inv = await giveItem(seller, item._id);
		await sellToBuyOrder(seller, inv._id, 400);
		await expect(cancelBuyOrder(stranger, order.id)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		const results = await Promise.allSettled(
			[0, 1, 2, 3, 4].map(() => cancelBuyOrder(buyer, order.id))
		);
		expect(rejectedCodes(results).filter((c) => c === "NOT_FOUND")).toEqual([]);
		const again = await cancelBuyOrder(buyer, order.id);
		expect(again).toMatchObject({
			filled: 1,
			held: 0,
			refunded: 800,
			status: "cancelled",
		});
		expect(await creditsOf(buyer)).toBe(5000 - 400);
		expect(
			await LedgerEntryModel.countDocuments({
				reason: "market.buyorder.cancel",
			})
		).toBe(1);
		expect(await creditsEverywhere()).toBe(5000);
		// A cancelled order cannot be sold into.
		const late = await giveItem(seller, item._id);
		await expect(sellToBuyOrder(seller, late._id, 1)).rejects.toMatchObject({
			code: "NO_BUY_ORDER",
		});
	});

	test("cancel racing a fill: paid or refunded, never both", async () => {
		for (let round = 0; round < 6; round += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: rounds run one after another
			const buyer = await makeUser(`buyer-${round}`, 1000);
			const seller = await makeUser(`seller-${round}`);
			const item = await makeItem(1000);
			const order = await placeBuyOrder(buyer, {
				itemId: item._id,
				priceCents: 700,
				quantity: 1,
			});
			const inv = await giveItem(seller, item._id);
			const [sold, cancelled] = await Promise.allSettled([
				sellToBuyOrder(seller, inv._id, 700),
				cancelBuyOrder(buyer, order.id),
			]);
			const after = await MarketBuyOrderModel.findById(order.id).lean();
			const sellerCredits = await creditsOf(seller);
			const buyerCredits = await creditsOf(buyer);
			expect(sellerCredits + buyerCredits).toBe(1000);
			if (after?.status === "filled") {
				expect(sold.status).toBe("fulfilled");
				expect(cancelled.status).toBe("rejected");
				expect([sellerCredits, buyerCredits]).toEqual([700, 300]);
				expect(await copiesOf(buyer, item._id)).toBe(1);
			} else {
				expect(after?.status).toBe("cancelled");
				expect(sold.status).toBe("rejected");
				expect([sellerCredits, buyerCredits]).toEqual([0, 1000]);
				expect(await copiesOf(seller, item._id)).toBe(1);
			}
		}
	});

	test("expiry refunds, notifies, and a second sweep does nothing", async () => {
		const buyer = await makeUser("buyer", 5000);
		const fresh = await makeUser("fresh", 5000);
		const seller = await makeUser("seller");
		const item = await makeItem(1000);
		const order = await placeBuyOrder(buyer, {
			itemId: item._id,
			priceCents: 400,
			quantity: 2,
		});
		const kept = await placeBuyOrder(fresh, {
			itemId: item._id,
			priceCents: 100,
			quantity: 1,
		});
		const later = new Date(Date.now() + BUY_ORDER_TTL_MS + 1000);
		await MarketBuyOrderModel.updateOne(
			{ _id: kept.id },
			{ $set: { expiresAt: new Date(later.getTime() + 60_000) } }
		);
		// Past its date but not swept yet: it is no longer sold into.
		await MarketBuyOrderModel.updateOne(
			{ _id: order.id },
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		const inv = await giveItem(seller, item._id);
		await expect(sellToBuyOrder(seller, inv._id, 400)).rejects.toMatchObject({
			code: "NO_BUY_ORDER",
		});
		const [a, b] = await Promise.all([
			expireBuyOrders(later),
			expireBuyOrders(later),
		]);
		expect(a.expired + b.expired).toBe(1);
		expect(a.refunded + b.refunded).toBe(800);
		expect(await expireBuyOrders(later)).toEqual({
			expired: 0,
			failed: 0,
			refunded: 0,
		});
		expect(await creditsOf(buyer)).toBe(5000);
		expect(await creditsOf(fresh)).toBe(4900);
		expect((await MarketBuyOrderModel.findById(order.id).lean())?.status).toBe(
			"expired"
		);
		const notes = await NotificationModel.find({
			type: "market.buyorder.expired",
		}).lean();
		expect(notes).toHaveLength(1);
		expect(String(notes[0]?.recipientId)).toBe(String(buyer.userId));
		await expect(cancelBuyOrder(buyer, order.id)).rejects.toMatchObject({
			code: "ORDER_CLOSED",
		});
		expect(await creditsEverywhere()).toBe(10_000);
	});

	test("an order that cannot be refunded does not hold up the others", async () => {
		const gone = await makeUser("gone", 1000);
		const buyer = await makeUser("buyer", 1000);
		const item = await makeItem(1000);
		const ids: string[] = [];
		for (const user of [gone, buyer]) {
			// biome-ignore lint/performance/noAwaitInLoops: the one that fails is first
			const { id } = await placeBuyOrder(user, {
				itemId: item._id,
				priceCents: 400,
				quantity: 1,
			});
			ids.push(id);
		}
		await ProfileModel.deleteOne({ userId: gone.userId });
		const later = new Date(Date.now() + BUY_ORDER_TTL_MS + 1000);
		// Batches of one: the next batch starts after the one that failed.
		expect(await expireBuyOrders(later, 1)).toEqual({
			expired: 1,
			failed: 1,
			refunded: 400,
		});
		expect(await creditsOf(buyer)).toBe(1000);
		const [stuck, closed] = await Promise.all(
			ids.map((id) => MarketBuyOrderModel.findById(id).lean())
		);
		expect(stuck?.status).toBe("open");
		expect(closed?.status).toBe("expired");
	});
});
