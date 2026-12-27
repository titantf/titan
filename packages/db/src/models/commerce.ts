// Work package: commerce
//
// Shop, cart, Titan Plus, gift cards, EXP packs, coupons/promotions, orders,
// gems exchange (Polar). Legacy tables: cart, coupon, coupon_claim, donation,
// orders, promotion_claim, stock. New collections: shop_purchases (purchase
// log + idempotency), payment_orders (Polar fulfilment ledger),
// plus_subscriptions (Polar subscription state).
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";
import {
	EXCHANGE_ORDER_STATUSES,
	EXCHANGE_ORDER_TYPES,
	exchangeItemSchema,
	tradeLookupSchema,
} from "./commerce-exchange";
import { exchangePayoutSchema } from "./commerce-payout";
import { otherTotals, paidCurrency } from "./shop-paid";

const { ObjectId, Mixed } = Schema.Types;

/**
 * Compound index / sort spec with an explicit key order (object literals get
 * their keys alphabetised by the formatter, and key order is significant).
 */
const keys = (...pairs: [string, 1 | -1][]): Record<string, 1 | -1> =>
	Object.fromEntries(pairs);

/* -------------------------------------------------------------------------- */
/* Constants shared by server, auth hooks and web                              */
/* -------------------------------------------------------------------------- */

/** Legacy "month" of Titan Plus: 2678400 s = 31 days. */
export const PLUS_MONTH_MS = 2_678_400_000;
/** Free trial length (legacy promotion 2): 604800 s = 7 days. */
export const PLUS_TRIAL_MS = 604_800_000;
/** Legacy `role.expire = 0` (lifetime Titan+) is stored as this sentinel. */
export const PLUS_LIFETIME = new Date("9999-12-31T00:00:00.000Z");

export const COUPON_REWARD_TYPES = ["gems", "credits", "plus"] as const;
export type CouponRewardType = (typeof COUPON_REWARD_TYPES)[number];

export const STOCK_TYPES = ["key", "refined"] as const;
export type StockType = (typeof STOCK_TYPES)[number];

/* -------------------------------------------------------------------------- */
/* cart → CartItem. One document per unit (legacy: one row per unit,           */
/* quantity = COUNT(*) grouped by item).                                       */
/* -------------------------------------------------------------------------- */
const cartItemSchema = new Schema(
	{
		...legacyField, // id
		addedAt: { default: Date.now, type: Date }, // date (unix ts)
		itemId: { ref: "StoreItem", required: true, type: ObjectId }, // item_id
		steamId: { type: String }, // steamid (Steam3 → SteamID64, denormalized)
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → user
	},
	{ collection: "cart_items", versionKey: false }
);
cartItemSchema.plugin(legacyPlugin);
cartItemSchema.index(keys(["userId", 1], ["itemId", 1], ["_id", 1]));

export const CartItemModel = defineModel("CartItem", cartItemSchema);
export type CartItem = InferSchemaType<typeof cartItemSchema>;

/* -------------------------------------------------------------------------- */
/* coupon → Coupon (promo codes + gift-card codes bought through Polar)        */
/* -------------------------------------------------------------------------- */
const couponSchema = new Schema(
	{
		...legacyField, // id
		/** Comeback code: the player must have been away this many days; 0 = everyone. */
		awayDays: { default: 0, min: 0, type: Number },
		/** Case-sensitive like legacy (`code = '...'`). Legacy allowed duplicates. */
		code: { required: true, trim: true, type: String }, // code
		/**
		 * `code` again, set on every coupon created by the app (never on imported
		 * legacy rows, which may share a code). Its unique index makes a second
		 * coupon with the same code a duplicate-key error (409 COUPON_EXISTS).
		 */
		codeKey: { trim: true, type: String },
		comments: { default: "", type: String }, // comments
		createdById: { ref: "User", type: ObjectId }, // new: staff who created it
		/** Set while staff have switched the code off (it cannot be redeemed); null = on. */
		disabledAt: { default: null, type: Date },
		/** null = never expires (legacy valid = 0). */
		expiresAt: { default: null, type: Date }, // date + valid
		/** "promo" (staff-created) or "giftcard" (bought with real money via Polar). */
		kind: { default: "promo", enum: ["promo", "giftcard"], type: String },
		paymentOrderId: { ref: "PaymentOrder", type: ObjectId }, // new: Polar gift card origin
		purchasedById: { ref: "User", type: ObjectId }, // new: gift card buyer
		/** gems: count; credits: cents; plus: months. Parsed from legacy `reward`. */
		rewardAmount: { min: 0, required: true, type: Number },
		/** Legacy free-text reward ("400 Gems", "$1000", "3 Month(s) Titan Plus"). */
		rewardText: { default: "", type: String }, // reward
		rewardType: { enum: COUPON_REWARD_TYPES, required: true, type: String },
		/** 0 = unlimited. */
		uses: { default: 0, min: 0, type: Number }, // uses
		usesRemaining: { default: 0, min: 0, type: Number }, // uses_remaining
		validFrom: { default: Date.now, type: Date }, // date
		validSeconds: { default: 0, min: 0, type: Number }, // valid (kept for display/audit)
	},
	{ collection: "coupons", timestamps: true }
);
couponSchema.plugin(legacyPlugin);
couponSchema.index({ code: 1 });
couponSchema.index(
	{ codeKey: 1 },
	{ partialFilterExpression: { codeKey: { $gt: "" } }, unique: true }
);
couponSchema.index(keys(["purchasedById", 1], ["createdAt", -1]));
couponSchema.index(
	{ paymentOrderId: 1 },
	{
		partialFilterExpression: { paymentOrderId: { $exists: true } },
		unique: true,
	}
);

export const CouponModel = defineModel("Coupon", couponSchema);
export type Coupon = InferSchemaType<typeof couponSchema>;

/* -------------------------------------------------------------------------- */
/* coupon_claim → CouponClaim. Unique (couponId, userId) fixes the legacy      */
/* check-then-insert double-redeem race.                                       */
/* -------------------------------------------------------------------------- */
const couponClaimSchema = new Schema(
	{
		...legacyField, // id
		claimedAt: { default: Date.now, type: Date }, // date
		/** Redeemed as a returning player: one of these per return. */
		comeback: { type: Boolean },
		couponId: { ref: "Coupon", required: true, type: ObjectId }, // coupon
		steamId: { type: String }, // steamid
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → user
	},
	{ collection: "coupon_claims", versionKey: false }
);
couponClaimSchema.plugin(legacyPlugin);
couponClaimSchema.index(keys(["couponId", 1], ["userId", 1]), {
	unique: true,
});
couponClaimSchema.index(keys(["userId", 1], ["_id", -1]));

export const CouponClaimModel = defineModel("CouponClaim", couponClaimSchema);
export type CouponClaim = InferSchemaType<typeof couponClaimSchema>;

/* -------------------------------------------------------------------------- */
/* donation → Donation (Titan Plus payments; top subscribers, payment history) */
/* -------------------------------------------------------------------------- */
const donationSchema = new Schema(
	{
		...legacyField, // id
		/** Integer cents in `currency`. Legacy DECIMAL × 100. */
		amountCents: { default: 0, min: 0, type: Number }, // value
		/** Legacy rows were SGD ("SG$"); Polar payments are USD. */
		currency: { default: "SGD", type: String },
		/** null when legacy date = 0 ("we did not store payment dates at this time"). */
		date: { default: Date.now, type: Date }, // date
		grantedById: { ref: "User", type: ObjectId }, // new: staff who recorded a manual payment
		months: { default: 0, type: Number }, // new: months of Titan+ granted
		paymentOrderId: { ref: "PaymentOrder", type: ObjectId }, // new: Polar order
		steamId: { type: String }, // steamid
		type: { default: "plus", type: String }, // type
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → user
	},
	{ collection: "donations", timestamps: true }
);
donationSchema.plugin(legacyPlugin);
donationSchema.index(keys(["userId", 1], ["date", -1]));
donationSchema.index({ date: -1 });
donationSchema.index(
	{ paymentOrderId: 1 },
	{
		partialFilterExpression: { paymentOrderId: { $exists: true } },
		unique: true,
	}
);

export const DonationModel = defineModel("Donation", donationSchema);
export type Donation = InferSchemaType<typeof donationSchema>;

/* -------------------------------------------------------------------------- */
/* orders → ExchangeOrder (gems exchange ledger + manual delivery queue)        */
/* -------------------------------------------------------------------------- */
const exchangeOrderSchema = new Schema(
	{
		...legacyField, // id (invoice number)
		/** Meaning depends on `type` — see EXCHANGE_ORDER_TYPES. */
		amount: { min: 0, required: true, type: Number }, // amount
		date: { default: Date.now, type: Date }, // date
		/** Gems debited for this order (Withdraw / Sell) — used for exact refunds. */
		gemsSpent: { default: 0, type: Number },
		/**
		 * Gem withdrawals: how many of `gemsSpent` came from the withdrawable part
		 * (@hype/db/lib/gem-parts). Absent on an order from before that was checked.
		 */
		gemsWithdrawable: { type: Number },
		handledAt: { type: Date },
		handledById: { ref: "User", type: ObjectId }, // new: admin who delivered/failed it
		/** Per-user idempotency key (double-click protection). */
		idempotencyKey: { type: String },
		/** Withdrawals of picked TF2 items. Missing on every other order. */
		items: { default: undefined, type: [exchangeItemSchema] },
		/** Metal orders: refined metal the player said they are sending by Steam trade. */
		metalRefined: { default: 0, min: 0, type: Number },
		note: { default: "", type: String },
		paymentOrderId: { ref: "PaymentOrder", type: ObjectId }, // new: Polar payment
		payout: { type: exchangePayoutSchema },
		/** Total price in USD cents for real-money orders (Buy Keys / Buy Refined). */
		priceCents: { default: 0, type: Number },
		status: {
			default: "pending",
			enum: EXCHANGE_ORDER_STATUSES,
			type: String,
		}, // status 0..3
		steamId: { type: String }, // steamid
		/** Stock units reserved at creation (released on refund). */
		stockReserved: { default: 0, type: Number },
		/** Metal orders that staff confirmed by hand. */
		tradeLookup: { type: tradeLookupSchema },
		type: { enum: EXCHANGE_ORDER_TYPES, required: true, type: String }, // type
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → user
	},
	{ collection: "exchange_orders", timestamps: true }
);
exchangeOrderSchema.plugin(legacyPlugin);
exchangeOrderSchema.index(keys(["userId", 1], ["date", -1], ["_id", -1]));
exchangeOrderSchema.index(keys(["status", 1], ["type", 1], ["userId", 1]));
exchangeOrderSchema.index(keys(["userId", 1], ["type", 1], ["date", -1]));
// One exchange order per Polar payment; refund/fulfil look orders up by it.
exchangeOrderSchema.index(
	{ paymentOrderId: 1 },
	{
		partialFilterExpression: { paymentOrderId: { $exists: true } },
		unique: true,
	}
);
exchangeOrderSchema.index(
	{ idempotencyKey: 1, userId: 1 },
	{
		partialFilterExpression: { idempotencyKey: { $gt: "" } },
		unique: true,
	}
);
// One waiting metal order per player (the guard behind POST /exchange/metal).
exchangeOrderSchema.index(
	{ userId: 1 },
	{ partialFilterExpression: { status: "awaiting_trade" }, unique: true }
);
// One Steam offer delivers one withdrawal.
exchangeOrderSchema.index(
	{ "payout.tradeOfferId": 1 },
	{
		partialFilterExpression: { "payout.tradeOfferId": { $gt: "" } },
		unique: true,
	}
);
// The bot makes one offer at a time: a second claim fails while one is open.
exchangeOrderSchema.index(
	{ "payout.state": 1 },
	{ partialFilterExpression: { "payout.state": "sending" }, unique: true }
);
// One copy of an item is held for one open order: two players never get the same.
exchangeOrderSchema.index(
	{ "items.assetId": 1 },
	{
		partialFilterExpression: {
			"items.assetId": { $gt: "" },
			status: "pending",
		},
		unique: true,
	}
);
// The stock read looks up which copies are held or already sent.
exchangeOrderSchema.index(keys(["items.assetId", 1], ["status", 1]), {
	partialFilterExpression: { "items.assetId": { $gt: "" } },
});

export const ExchangeOrderModel = defineModel(
	"ExchangeOrder",
	exchangeOrderSchema
);
export type ExchangeOrder = InferSchemaType<typeof exchangeOrderSchema>;

/* -------------------------------------------------------------------------- */
/* promotion_claim → PromotionClaim (1 = #StayHome free month, 2 = 7-day trial) */
/* -------------------------------------------------------------------------- */
const promotionClaimSchema = new Schema(
	{
		...legacyField, // id
		date: { default: Date.now, type: Date }, // date
		promotionId: { required: true, type: Number }, // promotionid
		remarks: { default: "Success", type: String }, // remarks
		steamId: { type: String }, // steamid
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → user
	},
	{ collection: "promotion_claims", versionKey: false }
);
promotionClaimSchema.plugin(legacyPlugin);
// userId first: also serves hasHadPlus `exists({ userId })`.
promotionClaimSchema.index({ userId: 1, promotionId: 1 }, { unique: true });

export const PromotionClaimModel = defineModel(
	"PromotionClaim",
	promotionClaimSchema
);
export type PromotionClaim = InferSchemaType<typeof promotionClaimSchema>;

/* -------------------------------------------------------------------------- */
/* stock → Stock (TF2 keys / refined available to sell or withdraw)            */
/* -------------------------------------------------------------------------- */
const stockSchema = new Schema(
	{
		/** USD price per unit in cents (legacy DECIMAL dollars × 100). */
		priceCents: { default: 0, min: 0, type: Number }, // price
		quantity: { default: 0, min: 0, type: Number }, // quantity
		type: { enum: STOCK_TYPES, required: true, type: String, unique: true }, // type (PK)
	},
	{ collection: "stock", timestamps: true }
);

export const StockModel = defineModel("Stock", stockSchema);
export type Stock = InferSchemaType<typeof stockSchema>;

/* -------------------------------------------------------------------------- */
/* ShopPurchase (new) — every credits/gems purchase (buy now, cart checkout,   */
/* gift card, plus gift, EXP pack). Unique (userId, requestId) makes repeated  */
/* submits of the same request idempotent.                                     */
/* -------------------------------------------------------------------------- */
const shopPurchaseSchema = new Schema(
	{
		currency: paidCurrency,
		items: [
			{
				_id: false,
				/** Only on an item paid in another currency (#233). */
				currency: String,
				itemId: { ref: "StoreItem", type: ObjectId },
				name: String,
				price: Number,
				quality: String,
			},
		],
		kind: {
			enum: [
				"item",
				"cart",
				"giftcard",
				"plus",
				"exppack",
				"supply",
				"cheatcode",
				"bundle",
			],
			required: true,
			type: String,
		},
		/**
		 * Hash of what was asked for (kind, item ids, recipient). A reused
		 * requestId with a different fingerprint is rejected instead of
		 * replaying another purchase.
		 */
		fingerprint: { type: String },
		otherTotals,
		recipientId: { ref: "User", type: ObjectId },
		/** Idempotency-Key of the request (unique per user: replays return this purchase). */
		requestId: { required: true, type: String },
		/** Total in `currency` units (credits: cents). */
		total: { required: true, type: Number },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "shop_purchases", timestamps: true }
);
shopPurchaseSchema.index({ requestId: 1, userId: 1 }, { unique: true });
shopPurchaseSchema.index(keys(["userId", 1], ["createdAt", -1]));

export const ShopPurchaseModel = defineModel(
	"ShopPurchase",
	shopPurchaseSchema
);
export type ShopPurchase = InferSchemaType<typeof shopPurchaseSchema>;

export const PAYMENT_ORDER_STATUSES = [
	"processing",
	"fulfilled",
	"partially_refunded",
	"refunded",
	"failed",
] as const;
export type PaymentOrderStatus = (typeof PAYMENT_ORDER_STATUSES)[number];

/* -------------------------------------------------------------------------- */
/* PaymentOrder (new) — Polar orders, keyed by Polar order id so webhook       */
/* redeliveries never fulfil twice.                                            */
/* -------------------------------------------------------------------------- */
const paymentOrderSchema = new Schema(
	{
		amountCents: { default: 0, type: Number }, // Polar total
		billingReason: { default: "", type: String },
		currency: { default: "usd", type: String },
		fulfilledAt: { type: Date },
		/** What fulfilment did (granted months, coupon code id, inventory item, ...). */
		fulfilment: { type: Mixed },
		polarCustomerId: { default: "", type: String },
		polarOrderId: { required: true, type: String, unique: true },
		polarProductId: { default: "", type: String },
		polarSubscriptionId: { type: String },
		productName: { default: "", type: String },
		/** "titan-plus" | "giftcard" | "exp-pack" | "gem-pack" | "exchange" | "unknown" */
		slug: { default: "unknown", type: String },
		/** Polar `refundedAmount` (cents) from the latest refund event. */
		refundedCents: { default: 0, type: Number },
		status: {
			default: "processing",
			enum: PAYMENT_ORDER_STATUSES,
			type: String,
		},
		/**
		 * Value a refund could not take back (redeemed gift card, used EXP
		 * packs, spent gems, delivered TF2 items). Non-empty → staff review needed.
		 */
		unrecovered: { type: Mixed },
		userId: { ref: "User", type: ObjectId },
	},
	{ collection: "payment_orders", timestamps: true }
);
paymentOrderSchema.index(keys(["userId", 1], ["createdAt", -1]));
paymentOrderSchema.index(keys(["status", 1], ["updatedAt", -1]));

export const PaymentOrderModel = defineModel(
	"PaymentOrder",
	paymentOrderSchema
);
export type PaymentOrder = InferSchemaType<typeof paymentOrderSchema>;

/* -------------------------------------------------------------------------- */
/* CheckoutIntent (new) — every Polar checkout is created by the API server    */
/* (never by the client), and what it was for is stored here keyed by the     */
/* Polar checkout id. Fulfilment trusts this, not the order metadata.          */
/* -------------------------------------------------------------------------- */
const checkoutIntentSchema = new Schema(
	{
		/** Expected net amount in cents when the server set the price (TF2 orders). */
		expectedCents: { type: Number },
		exchangeOrderId: { ref: "ExchangeOrder", type: ObjectId },
		/** The payment that came in for this checkout; unset while it is waited for. */
		paymentOrderId: { ref: "PaymentOrder", type: ObjectId },
		polarCheckoutId: { required: true, type: String, unique: true },
		/** Gift card recipient picked by the buyer (validated user id). */
		recipientId: { ref: "User", type: ObjectId },
		slug: {
			enum: ["titan-plus", "giftcard", "exp-pack", "gem-pack", "exchange"],
			required: true,
			type: String,
		},
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "checkout_intents", timestamps: true }
);
checkoutIntentSchema.index(keys(["userId", 1], ["createdAt", -1]));

export const CheckoutIntentModel = defineModel(
	"CheckoutIntent",
	checkoutIntentSchema
);
export type CheckoutIntent = InferSchemaType<typeof checkoutIntentSchema>;

/* -------------------------------------------------------------------------- */
/* PlusSubscription (new) — Polar Titan+ subscription state per user.          */
/* -------------------------------------------------------------------------- */
const plusSubscriptionSchema = new Schema(
	{
		cancelAtPeriodEnd: { default: false, type: Boolean },
		currentPeriodEnd: { type: Date },
		// Polar's modifiedAt of the last applied event: older events are ignored.
		polarModifiedAt: { type: Date },
		polarSubscriptionId: { required: true, type: String, unique: true },
		revokedAt: { type: Date },
		status: { default: "active", type: String },
		/** Titan+ time (ms) the revocation took back; 0 once its payment is refunded. */
		takenMs: { type: Number },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "plus_subscriptions", timestamps: true }
);
plusSubscriptionSchema.index(keys(["userId", 1], ["updatedAt", -1]));

export const PlusSubscriptionModel = defineModel(
	"PlusSubscription",
	plusSubscriptionSchema
);
export type PlusSubscription = InferSchemaType<typeof plusSubscriptionSchema>;

/* -------------------------------------------------------------------------- */
/* Legacy table map (migration tooling): moved to ./commerce-legacy-map.       */
/* -------------------------------------------------------------------------- */
export { commerceLegacyTableMap } from "./commerce-legacy-map";
