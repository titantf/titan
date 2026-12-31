// Buy orders: escrow on placing, the limits, selling into an order (also 20
// sellers at once). Cancel and expiry: buy-orders.cancel.test.ts.
import { describe, expect, test } from "bun:test";
import {
	BUY_ORDER_MAX_OPEN,
	BUY_ORDER_MAX_QUANTITY,
} from "@hype/contracts/market-exchange";
import {
	InventoryItemModel,
	LedgerEntryModel,
	MarketBuyOrderModel,
	MarketSaleModel,
	NotificationModel,
} from "@hype/db";

import { sellToBuyOrder } from "./buy-order-fill";
import { itemViewerState, orderBook } from "./buy-order-views";
import { BUY_ORDER_TTL_MS, placeBuyOrder } from "./buy-orders";
import {
	copiesOf,
	creditsEverywhere,
	creditsOf,
	fulfilled,
	giveItem,
	makeItem,
	makeUser,
	setupMarketDb,
} from "./exchange-test-helpers";
import { createListing, resolveStoreItem } from "./listings";
import { giveWeapon } from "./market.fixtures";
import { itemSummary } from "./sales";

setupMarketDb();

describe("placing a buy order", () => {
	test("holds price × quantity at once and names the order in the ledger", async () => {
		const buyer = await makeUser("buyer", 5000);
		const item = await makeItem(1000);
		const order = await placeBuyOrder(buyer, {
			itemId: item._id,
			priceCents: 410,
			quantity: 3,
		});
		expect(order).toMatchObject({
			filled: 0,
			held: 1230,
			price: 410,
			quantity: 3,
			remaining: 3,
			status: "open",
		});
		expect(await creditsOf(buyer)).toBe(3770);
		expect(await creditsEverywhere()).toBe(5000);
		const [entry] = await LedgerEntryModel.find({}).lean();
		expect(entry).toMatchObject({
			delta: -1230,
			reason: "market.buyorder.place",
			refId: order.id,
			refType: "MarketBuyOrder",
		});
		const expires = Date.parse(order.expiresAt) - Date.parse(order.createdAt);
		expect(Math.abs(expires - BUY_ORDER_TTL_MS)).toBeLessThan(5000);
		const book = await orderBook(String(item._id));
		expect(book).toEqual({
			levels: [{ price: 410, quantity: 3 }],
			orders: 1,
			wanted: 3,
		});
		expect(await itemSummary(String(item._id))).toMatchObject({
			orderCount: 1,
			ordersWanted: 3,
			topOrder: 410,
		});
	});

	test("limits: quantity, the 2× price cap, the balance, one per item, open orders", async () => {
		const buyer = await makeUser("buyer", 1000);
		const item = await makeItem(1000);
		const place = (priceCents: number, quantity: number) =>
			placeBuyOrder(buyer, { itemId: item._id, priceCents, quantity });
		await expect(place(100, 0)).rejects.toMatchObject({
			code: "INVALID_QUANTITY",
		});
		await expect(place(1, BUY_ORDER_MAX_QUANTITY + 1)).rejects.toMatchObject({
			code: "INVALID_QUANTITY",
		});
		await expect(place(0, 1)).rejects.toMatchObject({ code: "INVALID_PRICE" });
		await expect(place(2001, 1)).rejects.toMatchObject({
			code: "PRICE_TOO_HIGH",
		});
		// 600 × 2 is more than the 1,000 the buyer has.
		await expect(place(600, 2)).rejects.toMatchObject({
			code: "INSUFFICIENT_FUNDS",
		});
		expect(await MarketBuyOrderModel.countDocuments({})).toBe(0);
		expect(await creditsOf(buyer)).toBe(1000);
		await place(500, 2);
		expect(await creditsOf(buyer)).toBe(0);
		await expect(place(1, 1)).rejects.toMatchObject({ code: "ORDER_EXISTS" });
	});

	test("at most BUY_ORDER_MAX_OPEN open orders, also when placed at once", async () => {
		const buyer = await makeUser("buyer", 100_000);
		const items = await Promise.all(
			Array.from({ length: BUY_ORDER_MAX_OPEN + 4 }, () => makeItem(1000))
		);
		const results = await Promise.allSettled(
			items.map((item) =>
				placeBuyOrder(buyer, { itemId: item._id, priceCents: 100, quantity: 1 })
			)
		);
		const open = await MarketBuyOrderModel.countDocuments({ status: "open" });
		expect(open).toBeLessThanOrEqual(BUY_ORDER_MAX_OPEN);
		expect(fulfilled(results)).toHaveLength(open);
		expect(await creditsOf(buyer)).toBe(100_000 - open * 100);
		expect(await creditsEverywhere()).toBe(100_000);
	});

	test("the same order placed twice at once exists once", async () => {
		const buyer = await makeUser("buyer", 5000);
		const item = await makeItem(1000);
		const results = await Promise.allSettled(
			[0, 1, 2, 3].map(() =>
				placeBuyOrder(buyer, { itemId: item._id, priceCents: 300, quantity: 2 })
			)
		);
		expect(fulfilled(results)).toHaveLength(1);
		expect(await MarketBuyOrderModel.countDocuments({})).toBe(1);
		expect(await creditsOf(buyer)).toBe(4400);
	});

	test("a cheaper listing is named first; the buyer may place the order anyway", async () => {
		const seller = await makeUser("seller", 5000);
		const buyer = await makeUser("buyer", 5000);
		const item = await makeItem(1000);
		const inv = await giveItem(seller, item._id);
		const { id } = await createListing(seller, inv._id, 390);
		const input = { itemId: item._id, priceCents: 410, quantity: 1 };
		const error = await placeBuyOrder(buyer, input).catch((e: unknown) => e);
		expect(error).toMatchObject({
			code: "LISTING_CHEAPER",
			details: { listingId: id, price: 390 },
		});
		expect(await creditsOf(buyer)).toBe(5000);
		// Nothing matched in the background: the listing is still for sale.
		await placeBuyOrder(buyer, { ...input, allowAboveListing: true });
		expect(await MarketSaleModel.countDocuments({})).toBe(0);
		// A player's own listing is not "a cheaper listing" for their own order.
		await expect(
			placeBuyOrder(seller, {
				itemId: item._id,
				priceCents: 400,
				quantity: 1,
			})
		).resolves.toMatchObject({ price: 400 });
	});
});

describe("selling into a buy order", () => {
	test("pays the order's price from escrow and delivers the item", async () => {
		const buyer = await makeUser("buyer", 5000);
		const seller = await makeUser("seller");
		const item = await makeItem(1000);
		const order = await placeBuyOrder(buyer, {
			itemId: item._id,
			priceCents: 410,
			quantity: 2,
		});
		const inv = await giveItem(seller, item._id, { paidPrice: 250 });
		// The seller agreed to at least 400: the sale pays the order's 410.
		const sold = await sellToBuyOrder(seller, inv._id, 400);
		expect(sold).toMatchObject({ fee: 0, net: 410, price: 410 });
		expect(await creditsOf(seller)).toBe(410);
		expect(await creditsOf(buyer)).toBe(5000 - 820);
		expect(await creditsEverywhere()).toBe(5000);
		expect(await copiesOf(seller, item._id)).toBe(0);
		const moved = await InventoryItemModel.findById(inv._id).lean();
		expect(String(moved?.userId)).toBe(String(buyer.userId));
		expect(moved?.steamId).toBe(buyer.steamId);
		expect(moved?.paidPrice).toBe(250);
		const after = await MarketBuyOrderModel.findById(order.id).lean();
		expect(after).toMatchObject({ filled: 1, remaining: 1, status: "open" });
		const [sale] = await MarketSaleModel.find({}).lean();
		expect(sale).toMatchObject({ price: 410, source: "buy_order" });
		expect(String(sale?.buyOrderId)).toBe(order.id);
		const fill = await LedgerEntryModel.findOne({
			reason: "market.buyorder.fill",
		}).lean();
		expect(fill).toMatchObject({
			delta: 410,
			refId: order.id,
			refType: "MarketBuyOrder",
		});
		const notes = await NotificationModel.find({}).lean();
		expect(notes.map((n) => n.type).sort()).toEqual([
			"market.buyorder.filled",
			"market.listing.sold",
		]);
		expect(
			String(
				notes.find((n) => n.type === "market.buyorder.filled")?.recipientId
			)
		).toBe(String(buyer.userId));
		expect(
			String(notes.find((n) => n.type === "market.listing.sold")?.recipientId)
		).toBe(String(seller.userId));
	});

	test("highest price first, never the seller's own order, never below what was shown", async () => {
		const low = await makeUser("low", 5000);
		const high = await makeUser("high", 5000);
		const seller = await makeUser("seller", 5000);
		const item = await makeItem(1000);
		const place = (who: typeof low, priceCents: number) =>
			placeBuyOrder(who, { itemId: item._id, priceCents, quantity: 1 });
		await place(low, 300);
		await place(seller, 900);
		const best = await place(high, 500);
		const [first, second, third] = await Promise.all(
			[0, 1, 2].map(() => giveItem(seller, item._id))
		);
		if (!(first && second && third)) {
			throw new Error("three copies");
		}
		const view = await resolveStoreItem(String(item._id));
		if (!view) {
			throw new Error("item view");
		}
		const state = await itemViewerState(seller.userId, view);
		// The seller's own 900 is not a price they can sell into.
		expect(state.sellNow).toBe(500);
		expect(state.owned).toBe(3);
		expect((await sellToBuyOrder(seller, first._id, 1)).price).toBe(500);
		expect((await MarketBuyOrderModel.findById(best.id).lean())?.status).toBe(
			"filled"
		);
		// Shown 500, but only 300 is left: refused, nothing moves.
		const error = await sellToBuyOrder(seller, second._id, 500).catch(
			(e: unknown) => e
		);
		expect(error).toMatchObject({
			code: "NO_BUY_ORDER",
			details: { topOrder: 300 },
		});
		expect((await sellToBuyOrder(seller, second._id, 300)).price).toBe(300);
		// Only the seller's own order is left.
		await expect(sellToBuyOrder(seller, third._id, 1)).rejects.toMatchObject({
			code: "NO_BUY_ORDER",
		});
		expect(await copiesOf(seller, item._id)).toBe(1);
		expect(await creditsEverywhere()).toBe(15_000);
	});

	test("Sell now takes a plain copy first, never a wrapped one", async () => {
		const seller = await makeUser("seller");
		const item = await makeItem(1000);
		const view = await resolveStoreItem(String(item._id));
		if (!view) {
			throw new Error("item view");
		}
		const give = async (fields: Record<string, unknown>): Promise<string> => {
			const copy = await giveItem(seller, item._id);
			await InventoryItemModel.updateOne({ _id: copy._id }, { $set: fields });
			return String(copy._id);
		};
		const state = () => itemViewerState(seller.userId, view);
		const picked = async () => (await state()).sellInventoryItemId;
		await give({ wrap: { at: new Date(), by: seller.userId } });
		expect(await picked()).toBeNull();
		expect((await state()).sellMarks).toBeNull();
		const unusual = await give({ unusual: 13 });
		expect(await picked()).toBe(unusual);
		// The question before the sale names it (#6107).
		expect((await state()).sellMarks).toEqual({ shiny: false, unusual: true });
		await give({ shiny: true });
		// On hold, but plain: the special copies stay where they are.
		const held = await give({ heldUntil: new Date(Date.now() + 86_400_000) });
		expect(await picked()).toBe(held);
		const over = await give({ heldUntil: new Date(Date.now() - 1000) });
		expect(await picked()).toBe(over);
		expect((await state()).sellMarks).toEqual({ shiny: false, unusual: false });
	});

	test("not the caller's item, a favourite: refused", async () => {
		const buyer = await makeUser("buyer", 5000);
		const seller = await makeUser("seller");
		const thief = await makeUser("thief");
		const item = await makeItem(1000);
		await placeBuyOrder(buyer, {
			itemId: item._id,
			priceCents: 400,
			quantity: 2,
		});
		const inv = await giveItem(seller, item._id);
		await expect(sellToBuyOrder(thief, inv._id, 1)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
		const fav = await giveItem(seller, item._id, { favourite: true });
		await expect(sellToBuyOrder(seller, fav._id, 1)).rejects.toMatchObject({
			code: "FAVOURITE",
		});
		expect(await creditsOf(thief)).toBe(0);
		expect(await MarketSaleModel.countDocuments({})).toBe(0);
	});

	test("an old stack is not sold as one copy: nothing moves", async () => {
		const buyer = await makeUser("buyer", 5000);
		const seller = await makeUser("seller");
		const item = await makeItem(1000);
		const order = await placeBuyOrder(buyer, {
			itemId: item._id,
			priceCents: 400,
			quantity: 1,
		});
		const view = await resolveStoreItem(String(item._id));
		if (!view) {
			throw new Error("item view");
		}
		const picked = async () =>
			(await itemViewerState(seller.userId, view)).sellInventoryItemId;
		const stack = await giveItem(seller, item._id, { quantity: 3 });
		expect(await picked()).toBeNull();
		await expect(sellToBuyOrder(seller, stack._id, 1)).rejects.toMatchObject({
			code: "ITEM_STACK",
		});
		expect(await creditsOf(seller)).toBe(0);
		expect(await InventoryItemModel.findById(stack._id).lean()).toMatchObject({
			quantity: 3,
			userId: seller.userId,
		});
		expect(await MarketBuyOrderModel.findById(order.id).lean()).toMatchObject({
			remaining: 1,
			status: "open",
		});
		// A single copy beside it is the one that is sold, also without a quantity.
		const single = await giveItem(seller, item._id);
		await InventoryItemModel.updateOne(
			{ _id: single._id },
			{ $unset: { quantity: 1 } }
		);
		expect(await picked()).toBe(String(single._id));
		await sellToBuyOrder(seller, single._id, 1);
		expect(await creditsOf(seller)).toBe(400);
	});

	test("a weapon that broke meanwhile: the seller reads why, nothing moves", async () => {
		const buyer = await makeUser("buyer", 5000);
		const seller = await makeUser("seller");
		const item = await makeItem(1000);
		const order = await placeBuyOrder(buyer, {
			itemId: item._id,
			priceCents: 400,
			quantity: 1,
		});
		const { _id } = await giveWeapon(seller, item._id, { broken: true });
		await expect(sellToBuyOrder(seller, _id, 1)).rejects.toMatchObject({
			code: "ITEM_BROKEN",
			message: "A broken weapon cannot be sold.",
		});
		expect(await copiesOf(seller, item._id)).toBe(1);
		expect(await creditsOf(seller)).toBe(0);
		expect(await MarketBuyOrderModel.findById(order.id).lean()).toMatchObject({
			remaining: 1,
			status: "open",
		});
	});

	test("20 sellers at once on an order for 3: exactly 3 sales", async () => {
		const buyer = await makeUser("buyer", 10_000);
		const item = await makeItem(1000);
		const order = await placeBuyOrder(buyer, {
			itemId: item._id,
			priceCents: 400,
			quantity: 3,
		});
		const sellers = await Promise.all(
			Array.from({ length: 20 }, (_, n) => makeUser(`seller-${n}`))
		);
		const copies = await Promise.all(sellers.map((s) => giveItem(s, item._id)));
		const results = await Promise.allSettled(
			sellers.map((s, n) => sellToBuyOrder(s, copies[n]?._id ?? "", 400))
		);
		expect(fulfilled(results)).toHaveLength(3);
		expect(await MarketSaleModel.countDocuments({})).toBe(3);
		const after = await MarketBuyOrderModel.findById(order.id).lean();
		expect(after).toMatchObject({ filled: 3, remaining: 0, status: "filled" });
		expect(await copiesOf(buyer, item._id)).toBe(3);
		const paid = await Promise.all(sellers.map((s) => creditsOf(s)));
		expect(paid.filter((c) => c === 400)).toHaveLength(3);
		expect(paid.filter((c) => c === 0)).toHaveLength(17);
		// Every seller who was not paid still has the item.
		const kept = await Promise.all(sellers.map((s) => copiesOf(s, item._id)));
		expect(kept.filter((n) => n === 1)).toHaveLength(17);
		expect(await creditsOf(buyer)).toBe(10_000 - 1200);
		expect(await creditsEverywhere()).toBe(10_000);
	});
});
