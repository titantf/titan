// Work package: tradebot
//
// Gems, credits and Titan+ paid with TF2 keys or Refined Metal through the
// Steam trade bot (apps/trade-bot). New collections only (no legacy tables):
//   key_payment_orders  — a user's intent to give N items for a product (code shown in the UI)
//   key_payments        — ledger of received items (one per fulfilled trade offer)
//   tradebot_donations  — items given for nothing (one per offer that named no order)
//   key_trade_offers    — every offer the bot decided on (processed ids, audit)
//   tradebot_nonces     — HMAC request nonces (replay protection, TTL)
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Compound index spec with explicit key order (formatters alphabetise object literals). */
const keys = (...pairs: [string, 1 | -1][]): Record<string, 1 | -1> =>
	Object.fromEntries(pairs);

/** What the player gives, and what the order pays. */
export const KEY_ORDER_ITEMS = ["keys", "refined"] as const;
export type KeyOrderItem = (typeof KEY_ORDER_ITEMS)[number];
export const KEY_ORDER_PRODUCTS = ["plus", "gems", "credits"] as const;
export type KeyOrderProduct = (typeof KEY_ORDER_PRODUCTS)[number];

/** Who makes the Steam offer for an order (BOT_ORDER_WAYS). */
export const KEY_ORDER_WAYS = ["bot", "self"] as const;
export type KeyOrderWay = (typeof KEY_ORDER_WAYS)[number];

export const KEY_PAYMENT_ORDER_STATUSES = [
	"pending", // waiting for the user's trade offer
	"held", // an offer for this order is held for manual review (escrow hold policy)
	"accepted", // bot claimed + accepted an offer, fulfilment in progress
	"fulfilled", // keys received, Titan+ granted
	"expired", // no valid offer before expiresAt
	"cancelled", // cancelled by the user
	"failed", // terminal failure (see failureReason)
] as const;
export type KeyPaymentOrderStatus = (typeof KEY_PAYMENT_ORDER_STATUSES)[number];

/** Statuses that count as the user's single "open" order. */
export const KEY_PAYMENT_OPEN_STATUSES = [
	"pending",
	"held",
	"accepted",
] as const;

/** The bot's own trade offer for an order (BOT_ORDER_OFFER_STATES without `cancelling`, which follows from the order). */
export const KEY_ORDER_BOT_OFFER_STATES = [
	"wanted",
	"sending",
	"sent",
	"closed",
	"failed",
	"extra",
] as const;
export type KeyOrderBotOfferState = (typeof KEY_ORDER_BOT_OFFER_STATES)[number];

export const KEY_TRADE_OFFER_STATES = [
	"claimed", // order reserved for this offer, bot is accepting it
	"fulfilled", // accepted on Steam and Titan+ granted
	"declined", // declined by the bot (reason)
	"held", // left open for manual review (escrow hold policy); the order is held for it
	"released", // accepted/held offer did not complete (declined/invalid/rolled back on Steam); order released
] as const;
export type KeyTradeOfferState = (typeof KEY_TRADE_OFFER_STATES)[number];

/* -------------------------------------------------------------------------- */
/* KeyPaymentOrder                                                             */
/* -------------------------------------------------------------------------- */
const keyPaymentOrderSchema = new Schema(
	{
		acceptedAt: { type: Date },
		/** The grant included the first-subscription bonus month (set on fulfilment). */
		bonusMonth: { type: Boolean },
		/** The trade offer the bot sends for this order by itself (unset = only the code way). */
		botOffer: {
			claimedAt: Date,
			/** Every offer the bot ever made for it: how a payment finds its order. */
			offerIds: { default: undefined, type: [String] },
			/** Why there is no offer now, or why staff look at it. */
			reason: String,
			sentAt: Date,
			state: { enum: KEY_ORDER_BOT_OFFER_STATES, type: String },
			tradeOfferId: String,
		},
		/** SteamID64 of the bot account that should receive the offer. */
		botSteamId: { default: "", type: String },
		cancelledAt: { type: Date },
		/** Short random code the user puts in the trade offer message (TITAN-XXXX-XXXX). */
		code: { required: true, type: String, unique: true },
		expiresAt: { required: true, type: Date },
		failureReason: { type: String },
		fulfilledAt: { type: Date },
		give: { default: "keys", enum: KEY_ORDER_ITEMS, type: String },
		/** Client Idempotency-Key of the create request (unique per user). */
		idempotencyKey: { type: String },
		keysPerMonth: { default: 0, type: Number },
		/** 0 when the order is paid with Refined Metal. */
		keysRequired: { min: 0, required: true, type: Number },
		/** Last decline reason shown to the user (wrong count, missing code, ...). */
		lastDecline: {
			at: Date,
			/** declined (bot declined an offer), held (manual review), released (trade failed on Steam). */
			kind: String,
			reason: String,
			tradeOfferId: String,
		},
		/** Titan+ orders only (0 for gems and credits). */
		months: { min: 0, required: true, type: Number },
		/** true while pending/accepted — unique per user (one open order). */
		open: { type: Boolean },
		/** Gems, or credits in cents, fixed when the order was made (0 for Titan+). */
		payout: { default: 0, min: 0, type: Number },
		plusUntil: { type: Date },
		product: { default: "plus", enum: KEY_ORDER_PRODUCTS, type: String },
		/** Refined Metal to give (0 when the order is paid with keys). */
		refinedRequired: { default: 0, min: 0, type: Number },
		/** The payment of this order was refunded / reversed (KeyPayment.refund). */
		refundedAt: { type: Date },
		status: {
			default: "pending",
			enum: KEY_PAYMENT_ORDER_STATUSES,
			type: String,
		},
		/** Payer SteamID64 (must equal the trade offer partner). */
		steamId: { required: true, type: String },
		/**
		 * Steam trade hold (escrow) of the payer: checked when the order is made
		 * (GetTradeHoldDurations), or reported by the bot for a trade Steam holds.
		 */
		tradeHold: {
			checkedAt: Date,
			days: Number,
			endsAt: Date,
			/** clear, held or unknown (Steam could not be asked). */
			status: String,
		},
		/** Steam trade offer that paid this order (set when the bot claims it). */
		tradeOfferId: { type: String },
		userId: { ref: "User", required: true, type: ObjectId },
		/** self = the player sends the items with the code, so the bot sends no offer (unset = the bot does when it can). */
		way: { enum: KEY_ORDER_WAYS, type: String },
	},
	{ collection: "key_payment_orders", timestamps: true }
);
keyPaymentOrderSchema.index(
	{ userId: 1 },
	{ partialFilterExpression: { open: true }, unique: true }
);
keyPaymentOrderSchema.index(keys(["userId", 1], ["idempotencyKey", 1]), {
	partialFilterExpression: { idempotencyKey: { $gt: "" } },
	unique: true,
});
keyPaymentOrderSchema.index(
	{ tradeOfferId: 1 },
	{
		partialFilterExpression: { tradeOfferId: { $gt: "" } },
		unique: true,
	}
);
keyPaymentOrderSchema.index(
	{ "botOffer.tradeOfferId": 1 },
	{
		partialFilterExpression: { "botOffer.tradeOfferId": { $gt: "" } },
		unique: true,
	}
);
keyPaymentOrderSchema.index(
	{ "botOffer.offerIds": 1 },
	{ partialFilterExpression: { "botOffer.offerIds": { $gt: "" } } }
);
keyPaymentOrderSchema.index(keys(["botOffer.state", 1], ["createdAt", 1]), {
	partialFilterExpression: { "botOffer.state": { $gt: "" } },
});
keyPaymentOrderSchema.index(keys(["status", 1], ["expiresAt", 1]));
keyPaymentOrderSchema.index(keys(["userId", 1], ["createdAt", -1]));
keyPaymentOrderSchema.index(keys(["steamId", 1], ["status", 1]));
keyPaymentOrderSchema.index(keys(["createdAt", -1], ["_id", -1]));

export const KeyPaymentOrderModel = defineModel(
	"KeyPaymentOrder",
	keyPaymentOrderSchema
);
export type KeyPaymentOrder = InferSchemaType<typeof keyPaymentOrderSchema>;

/* -------------------------------------------------------------------------- */
/* KeyPayment — ledger of received keys. Unique tradeOfferId + orderId makes  */
/* fulfilment idempotent (same offer reported twice → one grant).             */
/* -------------------------------------------------------------------------- */
const keyPaymentSchema = new Schema(
	{
		/** Asset ids of the received keys (post-trade ids when known). */
		assetIds: { default: [], type: [String] },
		bonusMonth: { default: false, type: Boolean },
		/** The row in the player's exchange history (gems and credits orders). */
		exchangeOrderId: { ref: "ExchangeOrder", type: ObjectId },
		grantedMs: { default: 0, type: Number },
		keys: { min: 0, required: true, type: Number },
		/** Admin who fulfilled manually (source = "manual"). */
		manualById: { ref: "User", type: ObjectId },
		months: { default: 0, min: 0, type: Number },
		note: { default: "", type: String },
		orderId: {
			ref: "KeyPaymentOrder",
			required: true,
			type: ObjectId,
			unique: true,
		},
		/** commerce PaymentOrder written by the Titan+ grant (billing history). */
		paymentOrderId: { ref: "PaymentOrder", type: ObjectId },
		/** Gems, or credits in cents, that were added (0 for Titan+). */
		payout: { default: 0, min: 0, type: Number },
		plusUntil: { type: Date },
		product: { default: "plus", enum: KEY_ORDER_PRODUCTS, type: String },
		receivedAt: { default: Date.now, type: Date },
		refined: { default: 0, min: 0, type: Number },
		refund: {
			/** Set by the bot's post-fulfil verification (Steam rolled the trade back). */
			automatic: Boolean,
			/** Titan+ time staff had already ended, so not taken again (#6163). */
			endedMs: Number,
			flaggedAt: Date,
			flaggedById: { ref: "User", type: ObjectId },
			note: String,
			/**
			 * Gems or credits the clawback could not take (already spent): the
			 * wallet never goes below 0, so the rest is owed and staff are told.
			 */
			owedAmount: Number,
			/** CHARGEBACK (admin flag) or STEAM_ROLLBACK (trade reversed on Steam). */
			reason: String,
			/** Gems or credits actually taken back (never below a zero balance). */
			revokedAmount: Number,
			/** Titan+ time actually removed (0 when nothing was revoked). */
			revokedMs: Number,
		},
		source: { default: "bot", enum: ["bot", "manual"], type: String },
		steamId: { required: true, type: String },
		/** Steam trade id of the completed exchange (bot payments). */
		tradeId: { type: String },
		tradeOfferId: { required: true, type: String, unique: true },
		/** Last ETradeStatus seen for the trade (3 = Complete). */
		tradeStatus: { type: Number },
		userId: { ref: "User", required: true, type: ObjectId },
		/** Last post-fulfil verification of the trade status (rollback detection). */
		verifiedAt: { type: Date },
		/** When the bot was last asked to look; Steam may not have answered. */
		verifyTriedAt: { type: Date },
	},
	{ collection: "key_payments", timestamps: true }
);
keyPaymentSchema.index(keys(["userId", 1], ["createdAt", -1]));
keyPaymentSchema.index(keys(["createdAt", -1], ["_id", -1]));
/** Asset ids are never paid twice (checked on fulfil). */
keyPaymentSchema.index({ assetIds: 1 });
keyPaymentSchema.index(keys(["source", 1], ["receivedAt", -1]));

export const KeyPaymentModel = defineModel("KeyPayment", keyPaymentSchema);
export type KeyPayment = InferSchemaType<typeof keyPaymentSchema>;

/* -------------------------------------------------------------------------- */
/* KeyTradeOffer — processed trade offers (bot idempotency + audit trail).     */
/* -------------------------------------------------------------------------- */
const keyTradeOfferSchema = new Schema(
	{
		/** Number of items the partner offered / asked for (audit only). */
		itemsToGive: { default: 0, type: Number },
		itemsToReceive: { default: 0, type: Number },
		orderId: { ref: "KeyPaymentOrder", type: ObjectId },
		partnerSteamId: { default: "", type: String },
		reason: { default: "", type: String },
		state: { enum: KEY_TRADE_OFFER_STATES, required: true, type: String },
		tradeOfferId: { required: true, type: String, unique: true },
		userId: { ref: "User", type: ObjectId },
	},
	{ collection: "key_trade_offers", timestamps: true }
);
keyTradeOfferSchema.index(keys(["state", 1], ["updatedAt", -1]));
keyTradeOfferSchema.index(keys(["orderId", 1], ["updatedAt", -1]));

export const KeyTradeOfferModel = defineModel(
	"KeyTradeOffer",
	keyTradeOfferSchema
);
export type KeyTradeOffer = InferSchemaType<typeof keyTradeOfferSchema>;

/* -------------------------------------------------------------------------- */
/* TradeBotDonation — items a Steam account gave the bot for nothing. The id   */
/* is the trade offer id, so one offer is one donation. Keyed by SteamID only: */
/* an account that signs up later finds its earlier donations.                 */
/* -------------------------------------------------------------------------- */
export const TRADEBOT_DONATION_STATES = [
	"accepting", // the bot may accept the offer
	"received", // the Steam trade is complete
	"released", // the trade did not complete, nothing was given
	"reversed", // Steam took the items back later
] as const;
export type TradeBotDonationState = (typeof TRADEBOT_DONATION_STATES)[number];

const tradeBotDonationSchema = new Schema(
	{
		/** Steam trade offer id. */
		_id: { type: String },
		items: [
			{
				_id: false,
				count: { min: 1, required: true, type: Number },
				kind: { enum: [...KEY_ORDER_ITEMS, "other"], type: String },
				name: { required: true, type: String },
			},
		],
		receivedAt: { type: Date },
		state: {
			default: "accepting",
			enum: TRADEBOT_DONATION_STATES,
			type: String,
		},
		steamId: { required: true, type: String },
		tradeId: { type: String },
		/** Last ETradeStatus seen for the trade (3 = Complete). */
		tradeStatus: { type: Number },
		/** Items without a price on the site. */
		unpricedItems: { default: 0, type: Number },
		/** Keys and refined at the site's price that day, USD cents. */
		valueCents: { default: 0, type: Number },
		verifiedAt: { type: Date },
		/** When the bot was last asked to look; Steam may not have answered. */
		verifyTriedAt: { type: Date },
	},
	{ collection: "tradebot_donations", timestamps: true }
);
tradeBotDonationSchema.index(keys(["steamId", 1], ["receivedAt", -1]));
tradeBotDonationSchema.index(keys(["state", 1], ["receivedAt", -1]));

export const TradeBotDonationModel = defineModel(
	"TradeBotDonation",
	tradeBotDonationSchema
);
export type TradeBotDonation = InferSchemaType<typeof tradeBotDonationSchema>;

/* -------------------------------------------------------------------------- */
/* TradeBotHeartbeat — single-instance lease + liveness of the bot (_id "bot"). */
/* -------------------------------------------------------------------------- */
const tradeBotHeartbeatSchema = new Schema(
	{
		_id: { type: String },
		at: { required: true, type: Date },
		healthy: { default: false, type: Boolean },
		/** Random id of the running bot process holding the lease. */
		instanceId: { required: true, type: String },
		/** Keys currently held by the bot account (null = unknown). */
		inventoryKeys: { type: Number },
		/** It can send the trade offer for an order (its own switch is on). */
		orderOffers: { default: false, type: Boolean },
		/** Bot paused intake (e.g. inventory hard cap reached). */
		paused: { default: false, type: Boolean },
	},
	{ collection: "tradebot_heartbeats", versionKey: false }
);

export const TradeBotHeartbeatModel = defineModel(
	"TradeBotHeartbeat",
	tradeBotHeartbeatSchema
);
export type TradeBotHeartbeat = InferSchemaType<typeof tradeBotHeartbeatSchema>;

/* -------------------------------------------------------------------------- */
/* TradeBotStock — what the bot can offer, as it last read it (_id "bot").      */
/* -------------------------------------------------------------------------- */
const tradeBotStockSchema = new Schema(
	{
		_id: { type: String },
		at: { required: true, type: Date },
		/** Every tradable item of the bot, under Steam's own name (market_hash_name). */
		items: [
			new Schema(
				{
					assetId: { required: true, type: String },
					name: { required: true, type: String },
				},
				{ _id: false }
			),
		],
	},
	{ collection: "tradebot_stock", versionKey: false }
);

export const TradeBotStockModel = defineModel(
	"TradeBotStock",
	tradeBotStockSchema
);
export type TradeBotStock = InferSchemaType<typeof tradeBotStockSchema>;

/* -------------------------------------------------------------------------- */
/* TradeBotNonce — signed bot request nonces, expire after the skew window.    */
/* -------------------------------------------------------------------------- */
const tradeBotNonceSchema = new Schema(
	{
		expiresAt: { required: true, type: Date },
		nonce: { required: true, type: String, unique: true },
	},
	{ collection: "tradebot_nonces", versionKey: false }
);
tradeBotNonceSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const TradeBotNonceModel = defineModel(
	"TradeBotNonce",
	tradeBotNonceSchema
);
export type TradeBotNonce = InferSchemaType<typeof tradeBotNonceSchema>;
