// Work package: market. Sales history, buy orders and "Trade for it" of the
// Marketplace, mounted at /api/market next to ../market.ts (same package,
// separate file). Business logic lives in ../../services/market/*.
//
// Public reads (the item itself, its summary, history, sales, orders) are
// viewer-independent, cached in process and publicly cacheable for a few
// seconds. Everything that moves credits or items needs a session, is rate
// limited and idempotent.
import {
	itemsOf,
	listingSchema,
	type MarketItemPage,
	marketItemPageSchema,
} from "@hype/contracts/market";
import {
	type BuyOrder,
	type BuyOrderBook,
	buyOrderBookSchema,
	buyOrderSchema,
	exchangeReadQuerySchema,
	type ItemViewerState,
	itemViewerStateSchema,
	type MarketSummary,
	MY_ORDER_BOXES,
	MY_SALE_SIDES,
	type MyOrdersSummary,
	marketSummarySchema,
	myOrdersSummarySchema,
	mySaleSchema,
	type PriceHistory,
	placeBuyOrderSchema,
	priceHistoryQuerySchema,
	priceHistorySchema,
	type SellToOrderResult,
	saleRecordSchema,
	sellToOrderResultSchema,
	sellToOrderSchema,
} from "@hype/contracts/market-exchange";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { type Context, Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	currentProfile,
	currentUser,
	notFound,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { sellToBuyOrder } from "../../services/market/buy-order-fill";
import {
	itemViewerState,
	myOrders,
	myOrdersSummary,
	orderBook,
} from "../../services/market/buy-order-views";
import {
	cancelBuyOrder,
	placeBuyOrder,
} from "../../services/market/buy-orders";
import { type Actor, parseDollars } from "../../services/market/common";
import {
	listingsForItem,
	resolveStoreItem,
} from "../../services/market/listing-views";
import {
	itemHistory,
	itemSummary,
	mySales,
	recentSales,
} from "../../services/market/sales";
import { marketItemTradeRoutes } from "./item-trades";

function actorOf(c: Context<AppEnv>): Actor {
	const user = currentUser(c);
	const profile = currentProfile(c);
	return {
		name: profile.name || user.name,
		steamId: profile.steamId ?? null,
		userId: user.id,
	};
}

const refParam = z.object({ ref: z.string().max(32) });
const idParam = z.object({ id: objectId });
const cursorPageOf = <T extends z.ZodType>(item: T) =>
	z.object({ items: z.array(item), nextCursor: z.string().nullable() });

/** Placing and cancelling orders. */
const orderLimit = rateLimit({
	key: "market.orders.write",
	max: 30,
	windowMs: 60_000,
});
/** Selling into an order. */
const dealLimit = rateLimit({
	key: "market.orders.deal",
	max: 30,
	windowMs: 60_000,
});

/** Seconds a public item read may be reused (the in-process cache is 15 s too). */
const ITEM_CACHE_SECONDS = 15;
const LONG_HISTORY_CACHE_SECONDS = 60;

async function itemOf(ref: string) {
	const item = await resolveStoreItem(ref);
	if (!item) {
		throw notFound("Unknown item");
	}
	return item;
}

export const marketExchangeRoutes = new Hono<AppEnv>()
	/* --------------------------- one item, public --------------------------- */
	.get(
		"/items/:ref",
		describe({
			response: marketItemPageSchema,
			summary:
				"One item of the Marketplace (ObjectId or legacy item_id), without its listings",
		}),
		validate("param", refParam),
		validate("query", exchangeReadQuerySchema),
		async (c) => {
			const body: MarketItemPage = {
				item: await itemOf(c.req.valid("param").ref),
			};
			cacheFor(c, ITEM_CACHE_SECONDS);
			return c.json(body);
		}
	)
	.get(
		"/items/:ref/summary",
		describe({
			response: marketSummarySchema,
			summary:
				"One item: lowest listing, median prices, volume, weekly change, top buy order",
		}),
		validate("param", refParam),
		validate("query", exchangeReadQuerySchema),
		async (c) => {
			const item = await itemOf(c.req.valid("param").ref);
			const body: MarketSummary = await itemSummary(item.id);
			cacheFor(c, ITEM_CACHE_SECONDS);
			return c.json(body);
		}
	)
	.get(
		"/items/:ref/history",
		describe({
			response: priceHistorySchema,
			summary:
				"Price history of one item: hourly buckets for 7d, UTC days for 30d and all",
		}),
		validate("param", refParam),
		validate("query", priceHistoryQuerySchema),
		async (c) => {
			const item = await itemOf(c.req.valid("param").ref);
			const { range } = c.req.valid("query");
			const body: PriceHistory = await itemHistory(item.id, range);
			cacheFor(
				c,
				range === "7d" ? ITEM_CACHE_SECONDS : LONG_HISTORY_CACHE_SECONDS
			);
			return c.json(body);
		}
	)
	.get(
		"/items/:ref/sales",
		describe({
			response: itemsOf(saleRecordSchema),
			summary: "Newest sales of one item (price and time, no names)",
		}),
		validate("param", refParam),
		validate("query", exchangeReadQuerySchema),
		async (c) => {
			const item = await itemOf(c.req.valid("param").ref);
			const items = await recentSales(item.id);
			cacheFor(c, ITEM_CACHE_SECONDS);
			return c.json({ items });
		}
	)
	.get(
		"/items/:ref/orders",
		describe({
			response: buyOrderBookSchema,
			summary: "Open buy orders of one item by price (no names)",
		}),
		validate("param", refParam),
		validate("query", exchangeReadQuerySchema),
		async (c) => {
			const item = await itemOf(c.req.valid("param").ref);
			const body: BuyOrderBook = await orderBook(item.id);
			cacheFor(c, ITEM_CACHE_SECONDS);
			return c.json(body);
		}
	)
	.get(
		"/items/:ref/listings",
		describe({
			response: cursorPageOf(listingSchema),
			summary:
				"Active listings of one item for the viewer: for credits, or asking for items",
		}),
		validate("param", refParam),
		validate(
			"query",
			cursorQuerySchema.extend({
				kind: z.enum(["credits", "items"]).default("credits"),
			})
		),
		async (c) => {
			const item = await itemOf(c.req.valid("param").ref);
			const { cursor, kind, limit } = c.req.valid("query");
			return c.json(
				await listingsForItem(item.id, cursor, limit, {
					kind,
					viewerId: c.get("user")?.id ?? null,
				})
			);
		}
	)

	/* -------------------------- one item, signed in ------------------------- */
	.get(
		"/items/:ref/me",
		describe({
			response: itemViewerStateSchema,
			summary:
				"The caller on one item: own buy order, sellable copies, the bid to sell into",
		}),
		requireUser,
		validate("param", refParam),
		async (c) => {
			const item = await itemOf(c.req.valid("param").ref);
			const body: ItemViewerState = await itemViewerState(
				currentUser(c).id,
				item
			);
			return c.json(body);
		}
	)

	/* ------------------------------ buy orders ------------------------------ */
	.post(
		"/orders",
		describe({
			errors: [
				{ code: "LISTING_CHEAPER", status: 409 },
				{ code: "ORDER_EXISTS", status: 409 },
				{ code: "TOO_MANY_ORDERS", status: 409 },
			],
			response: buyOrderSchema,
			status: 201,
			summary:
				"Place a buy order (price in dollars); price × quantity is held at once",
		}),
		requireUser,
		orderLimit,
		idempotent(),
		validate("json", placeBuyOrderSchema),
		async (c) => {
			const { allowAboveListing, itemId, price, quantity } =
				c.req.valid("json");
			const body: BuyOrder = await placeBuyOrder(actorOf(c), {
				allowAboveListing,
				itemId,
				priceCents: parseDollars(price),
				quantity,
			});
			return c.json(body, 201);
		}
	)
	.get(
		"/orders/mine",
		describe({
			response: cursorPageOf(buyOrderSchema),
			summary: "The caller's buy orders: open, or closed",
		}),
		requireUser,
		validate(
			"query",
			cursorQuerySchema.extend({ box: z.enum(MY_ORDER_BOXES).default("open") })
		),
		async (c) => {
			const { box, cursor, limit } = c.req.valid("query");
			return c.json(await myOrders(currentUser(c).id, box, cursor, limit));
		}
	)
	.get(
		"/orders/summary",
		describe({
			response: myOrdersSummarySchema,
			summary: "Credits held by the caller's open buy orders",
		}),
		requireUser,
		async (c) => {
			const body: MyOrdersSummary = await myOrdersSummary(currentUser(c).id);
			return c.json(body);
		}
	)
	.post(
		"/orders/sell",
		describe({
			errors: [{ code: "NO_BUY_ORDER", status: 409 }],
			response: sellToOrderResultSchema,
			summary:
				"Sell an inventory item into the highest buy order at or above minPrice (cents)",
		}),
		requireUser,
		dealLimit,
		idempotent(),
		validate("json", sellToOrderSchema),
		async (c) => {
			const { inventoryItemId, minPrice } = c.req.valid("json");
			const body: SellToOrderResult = await sellToBuyOrder(
				actorOf(c),
				inventoryItemId,
				minPrice
			);
			return c.json(body);
		}
	)
	.post(
		"/orders/:id/cancel",
		describe({
			errors: [{ code: "ORDER_CLOSED", status: 409 }],
			response: buyOrderSchema,
			summary: "Cancel own buy order (what it holds returns to the balance)",
		}),
		requireUser,
		orderLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const body: BuyOrder = await cancelBuyOrder(
				actorOf(c),
				c.req.valid("param").id
			);
			return c.json(body);
		}
	)

	/* ------------------------- sales and purchases -------------------------- */
	.get(
		"/sales/mine",
		describe({
			response: cursorPageOf(mySaleSchema),
			summary: "The caller's own purchases or sales, newest first",
		}),
		requireUser,
		validate(
			"query",
			cursorQuerySchema.extend({
				side: z.enum(MY_SALE_SIDES).default("bought"),
			})
		),
		async (c) => {
			const { cursor, limit, side } = c.req.valid("query");
			return c.json(await mySales(currentUser(c).id, side, cursor, limit));
		}
	)

	/* ---------- listings that ask for items (./item-trades.ts) -------------- */
	.route("/", marketItemTradeRoutes);
