// Work package: tradebot
//
// Titan+ paid with TF2 Mann Co. Supply Crate Keys through the Steam trade bot
// (apps/trade-bot). New collections only (no legacy tables):
//   key_payment_orders  — a user's intent to pay N keys for M months (code shown in the UI)
//   key_payments        — ledger of received keys (one per fulfilled trade offer)
//   key_trade_offers    — every offer the bot decided on (processed ids, audit)
//   tradebot_nonces     — HMAC request nonces (replay protection, TTL)
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Compound index spec with explicit key order (formatters alphabetise object literals). */
const keys = (...pairs: [string, 1 | -1][]): Record<string, 1 | -1> =>
	Object.fromEntries(pairs);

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
		/** SteamID64 of the bot account that should receive the offer. */
		botSteamId: { default: "", type: String },
		cancelledAt: { type: Date },
		/** Short random code the user puts in the trade offer message (HYPE-XXXX-XXXX). */
		code: { required: true, type: String, unique: true },
		expiresAt: { required: true, type: Date },
		failureReason: { type: String },
		fulfilledAt: { type: Date },
		/** Client Idempotency-Key of the create request (unique per user). */
		idempotencyKey: { type: String },
		keysPerMonth: { default: 0, type: Number },
		keysRequired: { min: 1, required: true, type: Number },
		/** Last decline reason shown to the user (wrong count, missing code, ...). */
		lastDecline: {
			at: Date,
			/** declined (bot declined an offer), held (manual review), released (trade failed on Steam). */
			kind: String,
			reason: String,
			tradeOfferId: String,
		},
		months: { min: 1, required: true, type: Number },
		/** true while pending/accepted — unique per user (one open order). */
		open: { type: Boolean },
		plusUntil: { type: Date },
		/** The payment of this order was refunded / reversed (KeyPayment.refund). */
		refundedAt: { type: Date },
		status: {
			default: "pending",
			enum: KEY_PAYMENT_ORDER_STATUSES,
			type: String,
		},
		/** Payer SteamID64 (must equal the trade offer partner). */
		steamId: { required: true, type: String },
		/** Steam trade offer that paid this order (set when the bot claims it). */
		tradeOfferId: { type: String },
		userId: { ref: "User", required: true, type: ObjectId },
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
		grantedMs: { default: 0, type: Number },
		keys: { min: 0, required: true, type: Number },
		/** Admin who fulfilled manually (source = "manual"). */
		manualById: { ref: "User", type: ObjectId },
		months: { min: 1, required: true, type: Number },
		note: { default: "", type: String },
		orderId: {
			ref: "KeyPaymentOrder",
			required: true,
			type: ObjectId,
			unique: true,
		},
		/** commerce PaymentOrder written by the Titan+ grant (billing history). */
		paymentOrderId: { ref: "PaymentOrder", type: ObjectId },
		plusUntil: { type: Date },
		receivedAt: { default: Date.now, type: Date },
		refund: {
			/** Set by the bot's post-fulfil verification (Steam rolled the trade back). */
			automatic: Boolean,
			flaggedAt: Date,
			flaggedById: { ref: "User", type: ObjectId },
			note: String,
			/** CHARGEBACK (admin flag) or STEAM_ROLLBACK (trade reversed on Steam). */
			reason: String,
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
