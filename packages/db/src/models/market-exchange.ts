// Work package: market (sales history and buy orders of the Marketplace).
//
// New collections, no legacy tables: the old site deleted a listing when it
// sold and kept no record of sales. Credits are integer cents.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* MarketSale: one row per item sold, written in the transaction of the sale. */
/* Append-only: the price history and every "recent sales" list read it.      */
/* -------------------------------------------------------------------------- */
/** "item_trade": a listing traded for items (no credit price, not in price stats). */
export const MARKET_SALE_SOURCES = [
	"listing",
	"buy_order",
	"item_trade",
] as const;
export type MarketSaleSource = (typeof MARKET_SALE_SOURCES)[number];

const marketSaleSchema = new Schema(
	{
		/** `soldAt` was rebuilt by the backfill and is not exact. */
		approximate: { type: Boolean },
		buyerId: { ref: "User", required: true, type: ObjectId },
		/** The buy order this sale filled (source "buy_order"). */
		buyOrderId: { ref: "MarketBuyOrder", type: ObjectId },
		/**
		 * Set when the sale counts in no median and no chart (wash-trade guard,
		 * services/market/settlement.ts): the same two accounts traded again
		 * within 7 days, or the price is under 1% of the 30-day median.
		 */
		excluded: { enum: ["repeat_pair", "outlier"], type: String },
		/** Credits paid on top of the items of an item trade, in cents. */
		extraCredits: { min: 0, type: Number },
		/** Fee kept from the seller, in cents (0 while the market has no fee). */
		fee: { default: 0, min: 0, type: Number },
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		/** The listing that was bought (source "listing"). */
		listingId: { ref: "MarketListing", type: ObjectId },
		/** What the buyer paid for the item, in cents. 0 for an item trade. */
		price: { min: 0, required: true, type: Number },
		sellerId: { ref: "User", required: true, type: ObjectId },
		soldAt: { required: true, type: Date },
		source: { enum: MARKET_SALE_SOURCES, required: true, type: String },
	},
	{
		collection: "market_sales",
		timestamps: { createdAt: true, updatedAt: false },
		versionKey: false,
	}
);
// Recent sales and the price window of one item, newest first.
marketSaleSchema.index({ itemId: 1, soldAt: -1, _id: -1 });
// One sale per listing: the buy cannot be recorded twice and the backfill of
// old sold listings is safe to run again.
marketSaleSchema.index(
	{ listingId: 1 },
	{ partialFilterExpression: { listingId: { $exists: true } }, unique: true }
);
// A player's purchases and sales, newest first.
marketSaleSchema.index({ buyerId: 1, soldAt: -1, _id: -1 });
marketSaleSchema.index({ sellerId: 1, soldAt: -1, _id: -1 });
// Daily roll-up: every sale of one UTC day.
marketSaleSchema.index({ soldAt: 1 });

export const MarketSaleModel = defineModel("MarketSale", marketSaleSchema);
export type MarketSale = InferSchemaType<typeof marketSaleSchema>;

/* -------------------------------------------------------------------------- */
/* MarketBuyOrder: a standing offer to buy `quantity` of one item at `price`. */
/* The credits it holds are exactly `price × remaining` while it is open:     */
/* they left the buyer's balance when it was placed, each fill pays one       */
/* `price` to a seller, and cancel or expiry gives the rest back.             */
/* -------------------------------------------------------------------------- */
export const BUY_ORDER_STATUSES = [
	"open",
	"filled",
	"cancelled",
	"expired",
] as const;
export type BuyOrderStatus = (typeof BUY_ORDER_STATUSES)[number];

const marketBuyOrderSchema = new Schema(
	{
		closedAt: { type: Date },
		expiresAt: { required: true, type: Date },
		/** Items bought so far. */
		filled: { default: 0, min: 0, type: Number },
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		/** Price per item in integer cents. */
		price: { min: 1, required: true, type: Number },
		quantity: { min: 1, required: true, type: Number },
		/** Credits given back on cancel or expiry, in cents. */
		refunded: { default: 0, min: 0, type: Number },
		/** Items still wanted. Every fill takes one, on a conditional update. */
		remaining: { min: 0, required: true, type: Number },
		status: {
			default: "open",
			enum: BUY_ORDER_STATUSES,
			required: true,
			type: String,
		},
		steamId: { type: String }, // buyer (denormalized SteamID64)
		userId: { ref: "User", required: true, type: ObjectId }, // buyer
	},
	{ collection: "market_buy_orders", timestamps: true }
);
// Matching and the depth list: open orders of one item, best price first,
// oldest first at the same price.
marketBuyOrderSchema.index({
	itemId: 1,
	status: 1,
	price: -1,
	createdAt: 1,
	_id: 1,
});
// One open order per player and item.
marketBuyOrderSchema.index(
	{ userId: 1, itemId: 1 },
	{ partialFilterExpression: { status: "open" }, unique: true }
);
// A player's orders by state, newest first.
marketBuyOrderSchema.index({ userId: 1, status: 1, createdAt: -1, _id: -1 });
// Expiry sweep.
marketBuyOrderSchema.index({ status: 1, expiresAt: 1 });
// Market overview: the highest open order of each listed item.
marketBuyOrderSchema.index({ status: 1, itemId: 1, price: -1 });

export const MarketBuyOrderModel = defineModel(
	"MarketBuyOrder",
	marketBuyOrderSchema
);
export type MarketBuyOrder = InferSchemaType<typeof marketBuyOrderSchema>;

/* -------------------------------------------------------------------------- */
/* MarketDailyBucket: the sales of one item on one UTC day, rolled up by the  */
/* `market-daily-buckets` job so the long chart ranges read one small row per */
/* day instead of every sale.                                                 */
/* -------------------------------------------------------------------------- */
const marketDailyBucketSchema = new Schema(
	{
		count: { min: 1, required: true, type: Number },
		/** 00:00 UTC of the day. */
		day: { required: true, type: Date },
		high: { required: true, type: Number },
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		low: { required: true, type: Number },
		median: { required: true, type: Number },
	},
	{
		collection: "market_daily_buckets",
		timestamps: { createdAt: false, updatedAt: true },
		versionKey: false,
	}
);
marketDailyBucketSchema.index({ itemId: 1, day: -1 }, { unique: true });
// The newest rolled day (where the next run continues).
marketDailyBucketSchema.index({ day: -1 });

export const MarketDailyBucketModel = defineModel(
	"MarketDailyBucket",
	marketDailyBucketSchema
);
export type MarketDailyBucket = InferSchemaType<typeof marketDailyBucketSchema>;
