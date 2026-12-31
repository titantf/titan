// Marketplace sales history and buy orders (/api/market/items/*,
// /api/market/orders/*, /api/market/sales/*): request and response shapes
// shared by the server and the clients.
//
// Money: credits are integer cents in every response. A price typed by the
// player travels as dollars (`4.1` or "4.10"), like the listing routes; a
// price the server quoted travels back as the same integer cents.
import { z } from "zod";

import { itemCopySchema } from "./item-copy";
import { dollarAmountSchema, marketItemSchema } from "./market";
import {
	BUY_ORDER_MAX_QUANTITY,
	LISTING_WANT_MAX_KINDS,
	LISTING_WANT_MAX_QUANTITY,
	PRICE_HISTORY_RANGES,
} from "./market-exchange-limits";

export {
	BUY_ORDER_DEPTH_LEVELS,
	BUY_ORDER_MAX_OPEN,
	BUY_ORDER_MAX_QUANTITY,
	BUY_ORDER_TTL_DAYS,
	LISTING_WANT_MAX_KINDS,
	LISTING_WANT_MAX_QUANTITY,
	MARKET_FEE_BPS,
	PRICE_HISTORY_MAX_DAYS,
	PRICE_HISTORY_RANGES,
	type PriceHistoryRange,
	RECENT_SALES_LIMIT,
} from "./market-exchange-limits";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;
const exchangeId = z.string().regex(OBJECT_ID_RE, "Invalid id");

/* -------------------------------- requests -------------------------------- */

export const placeBuyOrderSchema = z.object({
	/**
	 * Place the order although a listing of another player is for sale at or
	 * below this price. Without it the answer is `409 LISTING_CHEAPER` with
	 * that listing, so the buyer can buy it instead.
	 */
	allowAboveListing: z.boolean().default(false),
	itemId: exchangeId,
	/** Dollars per item, as typed. */
	price: dollarAmountSchema,
	quantity: z.number().int().min(1).max(BUY_ORDER_MAX_QUANTITY),
});
export type PlaceBuyOrderBody = z.input<typeof placeBuyOrderSchema>;

export const sellToOrderSchema = z.object({
	inventoryItemId: exchangeId,
	/**
	 * The buy order price the seller was shown, in cents. The sale goes to the
	 * highest open order at or above it and pays that order's price, never
	 * less.
	 */
	minPrice: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
});
export type SellToOrderBody = z.input<typeof sellToOrderSchema>;

export const tradeForListingSchema = z.object({
	/**
	 * The inventory copies the buyer gives, exactly as many per wanted item as
	 * asked. Left out: the server picks copies that are neither equipped nor
	 * favourited, oldest first.
	 */
	give: z
		.array(exchangeId)
		.max(LISTING_WANT_MAX_KINDS * LISTING_WANT_MAX_QUANTITY)
		.optional(),
	/** The listed weapon's `item.wear.percent` as the buyer saw it. */
	wear: z.number().int().min(0).max(200).optional(),
});
export type TradeForListingBody = z.input<typeof tradeForListingSchema>;

/** `v` only makes the URL new after the viewer's own action (browser cache). */
export const exchangeReadQuerySchema = z.object({
	v: z.string().max(24).optional(),
});

export const priceHistoryQuerySchema = exchangeReadQuerySchema.extend({
	range: z.enum(PRICE_HISTORY_RANGES).default("7d"),
});

export const MY_ORDER_BOXES = ["open", "closed"] as const;
export type MyOrderBox = (typeof MY_ORDER_BOXES)[number];

export const MY_SALE_SIDES = ["bought", "sold"] as const;
export type MySaleSide = (typeof MY_SALE_SIDES)[number];

/* -------------------------------- responses ------------------------------- */

/** The numbers of one item. Null means "no data yet". */
export const marketSummarySchema = z.object({
	/**
	 * Median sale price of the last 7 days against the 7 days before, in
	 * percent. Null when either week has no sale.
	 */
	change7dPct: z.number().nullable(),
	/** Lowest active listing, in cents. */
	lowestListing: z.number().nullable(),
	median7d: z.number().nullable(),
	median24h: z.number().nullable(),
	/** Open buy orders. */
	orderCount: z.number(),
	/** Items wanted by all open buy orders. */
	ordersWanted: z.number(),
	/** The highest price an open buy order offers, in cents. */
	topOrder: z.number().nullable(),
	volume7d: z.number(),
	volume24h: z.number(),
});
export type MarketSummary = z.infer<typeof marketSummarySchema>;

/** One bucket of sales: an hour in the 7 day range, a UTC day in the others. */
export const pricePointSchema = z.object({
	high: z.number(),
	low: z.number(),
	/** Median sale price in the bucket, in cents. */
	median: z.number(),
	/** Start of the bucket (ISO, UTC). */
	t: z.string(),
	/** Items sold in the bucket. */
	volume: z.number(),
});
export type PricePoint = z.infer<typeof pricePointSchema>;

/** Only buckets with a sale are sent, oldest first. */
export const priceHistorySchema = z.object({
	bucket: z.enum(["hour", "day"]),
	points: z.array(pricePointSchema),
	range: z.enum(PRICE_HISTORY_RANGES),
});
export type PriceHistory = z.infer<typeof priceHistorySchema>;

/** One sale as everybody sees it: what was paid and when, nobody's name. */
export const saleRecordSchema = z.object({
	/** The time was rebuilt from an old listing and is not exact. */
	approximate: z.boolean(),
	/**
	 * False when the sale is left out of medians and the chart: an item
	 * trade, a repeat sale between the same two accounts within 7 days, or a
	 * price under 1% of the 30-day median.
	 */
	counted: z.boolean(),
	/** The listing was traded for items: `price` is 0 and counts in no median. */
	forItems: z.boolean(),
	id: z.string(),
	/** Price paid, in cents. */
	price: z.number(),
	soldAt: z.string(),
	/** A seller sold into a standing buy order (not a listing bought). */
	viaBuyOrder: z.boolean(),
});
export type SaleRecord = z.infer<typeof saleRecordSchema>;

/** Open buy orders at one price. */
export const buyOrderLevelSchema = z.object({
	/** Offered price per item, in cents. */
	price: z.number(),
	/** Items wanted at this price. */
	quantity: z.number(),
});
export type BuyOrderLevel = z.infer<typeof buyOrderLevelSchema>;

/** The buy orders of one item, highest price first, nobody's name. */
export const buyOrderBookSchema = z.object({
	levels: z.array(buyOrderLevelSchema),
	/** Open buy orders (all levels, also those not listed). */
	orders: z.number(),
	/** Items wanted (all levels). */
	wanted: z.number(),
});
export type BuyOrderBook = z.infer<typeof buyOrderBookSchema>;

export const BUY_ORDER_STATUSES = [
	"open",
	"filled",
	"cancelled",
	"expired",
] as const;
export type BuyOrderStatus = (typeof BUY_ORDER_STATUSES)[number];

/** A buy order as its owner sees it. */
export const buyOrderSchema = z.object({
	closedAt: z.string().nullable(),
	createdAt: z.string(),
	expiresAt: z.string(),
	/** Items bought so far. */
	filled: z.number(),
	/** Credits held for this order right now, in cents (0 once closed). */
	held: z.number(),
	id: z.string(),
	item: marketItemSchema.nullable(),
	/** Price per item, in cents. */
	price: z.number(),
	quantity: z.number(),
	/** Credits given back when the order was cancelled or expired, in cents. */
	refunded: z.number(),
	/** Items still wanted. */
	remaining: z.number(),
	status: z.enum(BUY_ORDER_STATUSES),
});
export type BuyOrder = z.infer<typeof buyOrderSchema>;

/** What the signed-in viewer can do on one item. */
export const itemViewerStateSchema = z.object({
	/** The viewer's open buy order on this item. */
	myOrder: buyOrderSchema.nullable(),
	/** Copies the viewer could sell (not favourited). */
	owned: z.number(),
	/** The copy "Sell now" and "Sell yours" use. */
	sellInventoryItemId: z.string().nullable(),
	/** What is special about that copy: a buy order pays nothing extra for it. */
	sellMarks: z.object({ shiny: z.boolean(), unusual: z.boolean() }).nullable(),
	/** The highest open buy order of another player, in cents. */
	sellNow: z.number().nullable(),
});
export type ItemViewerState = z.infer<typeof itemViewerStateSchema>;

export const sellToOrderResultSchema = z.object({
	/** Fee kept from the price, in cents (0: the market has no fee). */
	fee: z.number(),
	item: marketItemSchema.nullable(),
	label: z.string(),
	/** Credits added to the seller's balance, in cents. */
	net: z.number(),
	/** The buy order's price, in cents. */
	price: z.number(),
});
export type SellToOrderResult = z.infer<typeof sellToOrderResultSchema>;

/** One copy the viewer owns of a wanted item, with its own marks (#1621). */
export const tradeCopySchema = z.object({
	...itemCopySchema.shape,
	equipped: z.boolean(),
	favourite: z.boolean(),
	inventoryItemId: z.string(),
});
export type TradeCopy = z.infer<typeof tradeCopySchema>;

/** What "Trade for it" would move, before the buyer confirms. */
export const tradeOptionsSchema = z.object({
	/** The viewer owns every wanted copy and has the credits on top. */
	canFulfil: z.boolean(),
	/** Credits on top, in cents. */
	credits: z.number(),
	wants: z.array(
		z.object({
			/** Every copy the viewer owns (at most 50). */
			copies: z.array(tradeCopySchema),
			item: marketItemSchema,
			/** The copies given unless the viewer picks others. */
			picked: z.array(z.string()),
			quantity: z.number(),
		})
	),
});
export type TradeOptions = z.infer<typeof tradeOptionsSchema>;

export const tradeForListingResultSchema = z.object({
	/**
	 * The buyer's own copy (#2058); null on a retried trade when it has moved
	 * on.
	 */
	copyId: z.string().nullable(),
	/** Credits paid on top, in cents. */
	credits: z.number(),
	/** How many inventory copies went to the seller. */
	gave: z.number(),
	item: marketItemSchema.nullable(),
	label: z.string(),
});
export type TradeForListingResult = z.infer<typeof tradeForListingResultSchema>;

export const myOrdersSummarySchema = z.object({
	/** Credits held by all open buy orders, in cents. */
	held: z.number(),
	/** Most open buy orders a player may have. */
	limit: z.number(),
	open: z.number(),
});
export type MyOrdersSummary = z.infer<typeof myOrdersSummarySchema>;

/** One of the caller's own sales or purchases. */
export const mySaleSchema = z.object({
	/** Credits paid on top of the items of an item trade, in cents. */
	extraCredits: z.number(),
	/** Fee kept from the seller, in cents. */
	fee: z.number(),
	/** The listing was traded for items (`price` is 0). */
	forItems: z.boolean(),
	id: z.string(),
	item: marketItemSchema.nullable(),
	price: z.number(),
	side: z.enum(MY_SALE_SIDES),
	soldAt: z.string(),
	/** Sold to the highest bidder of an auction. */
	viaAuction: z.boolean(),
	viaBuyOrder: z.boolean(),
});
export type MySale = z.infer<typeof mySaleSchema>;
