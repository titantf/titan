// Supply Store (commerce): offers Titan sells itself (limited stock, a sale
// window, a delivery time) and the orders players place on them.
//
// Money: an order is charged through the shop purchase path (`ShopPurchase`,
// ledger ref = the purchase id) in the same transaction that takes its stock
// unit and its per-player allowance. Refunds are ledger credits with the
// order as their ref. An order leaves `queued` exactly once: every transition
// is a conditional update on the status.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/**
 * Compound index spec with an explicit key order (object literals get their
 * keys alphabetised by the formatter, and key order is significant).
 */
const keys = (...pairs: [string, 1 | -1][]): Record<string, 1 | -1> =>
	Object.fromEntries(pairs);

export const SUPPLY_ORDER_STATUS_VALUES = [
	"queued", // charged, waiting for its delivery time
	"delivered", // items are in the recipient's inventory
	"cancelled", // cancelled by the buyer before delivery, refunded in full
	"refunded", // refunded by staff before delivery
	"failed", // stopped by staff, not refunded yet (staff refund or deliver it)
] as const;
export type SupplyOrderStatusValue =
	(typeof SUPPLY_ORDER_STATUS_VALUES)[number];

const supplyLineSchema = new Schema(
	{
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		quantity: { default: 1, min: 1, required: true, type: Number },
	},
	{ _id: false }
);

/* -------------------------------------------------------------------------- */
/* SupplyOffer                                                                 */
/* -------------------------------------------------------------------------- */
const supplyOfferSchema = new Schema(
	{
		/** Usual price struck through on the card (daily deals); null = none. */
		compareAtPrice: { default: null, min: 1, type: Number },
		createdById: { ref: "User", type: ObjectId },
		currency: { enum: ["credits", "gems"], required: true, type: String },
		/** Hours from the order to the delivery: 24 or more (contract). */
		deliveryHours: { default: 24, min: 0, required: true, type: Number },
		/** End of the sale window (UTC); null = no end. */
		endsAt: { default: null, type: Date },
		/** Only obtainable here (shown on the card). */
		exclusive: { default: false, type: Boolean },
		/** What one order delivers. Fixed once the offer exists. */
		items: { default: [], type: [supplyLineSchema] },
		/**
		 * What `perPlayerLimit` counts: "offer" = orders held of the whole
		 * sale, "day" = orders placed on one UTC day (always-in-stock offers).
		 */
		limitPeriod: {
			default: "offer",
			enum: ["offer", "day"],
			required: true,
			type: String,
		},
		/** Orders one player may hold (queued or delivered); null = no limit. */
		perPlayerLimit: { default: null, min: 1, type: Number },
		pitch: { default: "", type: String },
		/** Price of one order in `currency` units (credits: cents). */
		price: { min: 1, required: true, type: Number },
		/** Put up by the daily rotation (supply-drop.ts); null = by staff. */
		rotation: { default: null, enum: ["drop", "deal"], type: String },
		/** When staff last put more units on sale: it is new again (#1559). */
		restockedAt: { type: Date },
		/** Set when the last unit was taken, cleared when a unit comes back. */
		soldOutAt: { default: null, type: Date },
		sort: { default: 0, type: Number },
		/** Start of the sale window (UTC). */
		startsAt: { default: Date.now, required: true, type: Date },
		/**
		 * Units left. Only read when `stockTotal` is a number. Never below 0:
		 * every take is `{ stockRemaining: { $gte: 1 } }` + `$inc: -1` inside
		 * the purchase transaction.
		 */
		stockRemaining: { default: 0, min: 0, type: Number },
		/** Units ever put on sale; null = unlimited. */
		stockTotal: { default: null, min: 1, type: Number },
		title: { required: true, type: String },
		/** Holds gift cards, Titan+ passes or EXP packs: root-only to change. */
		valueItems: { default: false, type: Boolean },
	},
	{ collection: "supply_offers", timestamps: true }
);
// Player page: offers whose window is open, opens soon or closed a day ago.
supplyOfferSchema.index(keys(["startsAt", 1], ["endsAt", 1], ["_id", 1]));
// Staff table, newest window first.
supplyOfferSchema.index(keys(["startsAt", -1], ["_id", -1]));
// Live daily deals (the shop's daily sales leave their items alone).
supplyOfferSchema.index(keys(["rotation", 1], ["endsAt", 1]));

export const SupplyOfferModel = defineModel("SupplyOffer", supplyOfferSchema);
export type SupplyOfferDoc = InferSchemaType<typeof supplyOfferSchema>;

/* -------------------------------------------------------------------------- */
/* SupplyOrder                                                                 */
/* -------------------------------------------------------------------------- */
const supplyOrderLineSchema = new Schema(
	{
		image: { default: "", type: String },
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		/** The copies came out of the item's own `shopLimit` (returned on cancel/refund). */
		limited: { type: Boolean },
		name: { default: "", type: String },
		quality: { default: "", type: String },
		quantity: { default: 1, min: 1, required: true, type: Number },
		type: { default: "", type: String },
	},
	{ _id: false }
);

const supplyOrderSchema = new Schema(
	{
		buyerId: { ref: "User", required: true, type: ObjectId },
		cancelledAt: { type: Date },
		currency: { enum: ["credits", "gems"], required: true, type: String },
		deliverAt: { required: true, type: Date },
		deliveredAt: { type: Date },
		/** Staff member of the last staff action (deliver now, fail, refund). */
		handledAt: { type: Date },
		handledById: { ref: "User", type: ObjectId },
		/** Inventory rows created on delivery. */
		inventoryIds: { default: [], type: [ObjectId] },
		/** Snapshot of what was ordered: later offer edits never change it. */
		items: { default: [], type: [supplyOrderLineSchema] },
		offerId: { ref: "SupplyOffer", required: true, type: ObjectId },
		/** The buyer keeps this gift off the drops feed (#1061). */
		offFeed: { type: Boolean },
		orderedAt: { default: Date.now, required: true, type: Date },
		/** Charged amount in `currency` units; the exact refund. */
		price: { min: 0, required: true, type: Number },
		/** The ShopPurchase that charged it (ledger ref of the debit). */
		purchaseId: { ref: "ShopPurchase", required: true, type: ObjectId },
		/** Staff reason of the last staff action. */
		reason: { default: "", type: String },
		/** Who gets the items: the buyer, or the player a gift was sent to. */
		recipientId: { ref: "User", required: true, type: ObjectId },
		/** Amount returned to the buyer (cancel or staff refund), once. */
		refundedAmount: { default: 0, min: 0, type: Number },
		status: {
			default: "queued",
			enum: SUPPLY_ORDER_STATUS_VALUES,
			required: true,
			type: String,
		},
		/** The order took a unit of limited stock (returned on cancel/refund). */
		stockTaken: { default: false, type: Boolean },
		title: { default: "", type: String },
	},
	{ collection: "supply_orders", timestamps: true }
);
// One order per purchase: a second guard behind the purchase's request id.
supplyOrderSchema.index({ purchaseId: 1 }, { unique: true });
// "My orders" (newest first) and the player search of the staff queue.
supplyOrderSchema.index(keys(["buyerId", 1], ["_id", -1]));
supplyOrderSchema.index(keys(["recipientId", 1], ["_id", -1]));
// Waiting deliveries of one buyer (header strip): next to arrive first.
supplyOrderSchema.index(keys(["buyerId", 1], ["status", 1], ["deliverAt", 1]));
// The delivery job (queued and due) and the staff queue by status.
supplyOrderSchema.index(keys(["status", 1], ["deliverAt", 1], ["_id", 1]));
supplyOrderSchema.index(keys(["status", 1], ["_id", -1]));
// Units an offer has out (staff table).
supplyOrderSchema.index(keys(["offerId", 1], ["status", 1]));
// The buyers of one offer, newest first (staff queue filtered by offer).
supplyOrderSchema.index(keys(["offerId", 1], ["_id", -1]));

export const SupplyOrderModel = defineModel("SupplyOrder", supplyOrderSchema);
export type SupplyOrderDoc = InferSchemaType<typeof supplyOrderSchema>;

/* -------------------------------------------------------------------------- */
/* SupplyBuyerCount: orders one buyer holds of one offer (per-player limit).   */
/* A single document per (buyer, offer): concurrent buys of the same player    */
/* write the same row, so they cannot both pass the limit.                     */
/* -------------------------------------------------------------------------- */
const supplyBuyerCountSchema = new Schema(
	{
		count: { default: 0, min: 0, required: true, type: Number },
		/**
		 * Offers with `limitPeriod: "day"`: the UTC day (`YYYY-MM-DD`) `count`
		 * belongs to. A buy on a later day starts the count again. null for
		 * whole-sale limits.
		 */
		day: { default: null, type: String },
		offerId: { ref: "SupplyOffer", required: true, type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "supply_buyer_counts", versionKey: false }
);
supplyBuyerCountSchema.index(keys(["userId", 1], ["offerId", 1]), {
	unique: true,
});

export const SupplyBuyerCountModel = defineModel(
	"SupplyBuyerCount",
	supplyBuyerCountSchema
);
export type SupplyBuyerCountDoc = InferSchemaType<
	typeof supplyBuyerCountSchema
>;
