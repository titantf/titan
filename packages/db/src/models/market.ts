// Work package: market
//
// Marketplace listings, mystery boxes, trade offers.
// Legacy tables: store_market, mysterybox, mysterybox_item, trade_offer,
// trade_item. Credits are integer cents (legacy DECIMAL dollars × 100).
// Item references point at the shared item models in ./items.
import { type InferSchemaType, Schema } from "mongoose";

import { exemptLegacy, legacyField, legacyPlugin } from "../lib/legacy";
import type { LegacyTableEntry } from "../lib/legacy-table-map";
import { defineModel } from "../lib/model";

const { ObjectId, Mixed } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* store_market → MarketListing                                               */
/* Legacy deleted the store_inventory row when listing and deleted the        */
/* store_market row on buy/remove. We keep the listing (status machine) so    */
/* buys/removals are conditional single-document transitions (no double buy) */
/* and keep a snapshot of the original inventory row so attributes survive.  */
/* -------------------------------------------------------------------------- */
export const LISTING_STATUSES = ["active", "sold", "removed"] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

const marketListingSchema = new Schema(
	{
		...legacyField, // id
		buyerId: { ref: "User", type: ObjectId }, // (new) who bought it
		closedAt: { type: Date }, // (new) sold / removed time
		/** (new) The listing asks for items (`wants`), not for a credit price. */
		forItems: { type: Boolean },
		itemId: { ref: "StoreItem", required: true, type: ObjectId }, // item_id
		/**
		 * Asking price in integer cents. For a listing that asks for items it is
		 * the credits on top (0: none); a credit listing is always above 0
		 * (services/market/price-cap.ts).
		 */
		price: {
			min: 0,
			required: true,
			type: Number,
			validate: {
				message: "A credit listing costs at least 1 cent.",
				// 0 only as "no credits on top" of an item-for-item listing.
				validator(this: unknown, value: number) {
					const doc = this as { forItems?: unknown } | null;
					return value >= 1 || doc?.forItems === true;
				},
			},
		}, // item_price
		sellerId: { ref: "User", required: true, type: ObjectId }, // steamid → user
		sellerSteamId: { type: String }, // steamid (denormalized SteamID64)
		/** Original InventoryItem fields (legacyId, quantity…) restored on buy/removal. */
		snapshot: { type: Mixed }, // (new)
		status: {
			default: "active",
			enum: LISTING_STATUSES,
			required: true,
			type: String,
		}, // (new; legacy row existence)
		/** (new) What a `forItems` listing asks for: 1 to 4 catalogue items. */
		wants: {
			default: undefined,
			type: [
				{
					_id: false,
					itemId: { ref: "StoreItem", required: true, type: ObjectId },
					quantity: { min: 1, required: true, type: Number },
				},
			],
		},
	},
	{ collection: "market_listings", timestamps: true }
);
marketListingSchema.plugin(legacyPlugin);
// Five legacy listings have no price (listed before list_item.php checked
// it). They stay listed so the seller can remove them and get the item back;
// a buy is refused because the wallet rejects a missing amount.
exemptLegacy(marketListingSchema, { price: ["required"] });
// Item detail: active listings of one item, cheapest first.
// _id is the cursor tie-breaker: without it every active match was sorted.
marketListingSchema.index({ itemId: 1, status: 1, price: 1, _id: 1 });
// Public overview: $match {status:"active"} → $group by itemId (min price) is
// served from this index instead of scanning sold/removed history.
marketListingSchema.index({ status: 1, itemId: 1, price: 1 });
marketListingSchema.index({ sellerId: 1, status: 1, createdAt: -1, _id: -1 });
// Marketplace list (services/market/pulse.ts): the newest active listings.
marketListingSchema.index({ status: 1, createdAt: -1, _id: -1 });
// Marketplace list, "I can trade for it" (services/market/browse.ts): the
// newest active listings that ask for items. Only those rows are indexed.
marketListingSchema.index(
	{ status: 1, forItems: 1, createdAt: -1, _id: -1 },
	{ partialFilterExpression: { forItems: true } }
);

export const MarketListingModel = defineModel(
	"MarketListing",
	marketListingSchema
);
export type MarketListing = InferSchemaType<typeof marketListingSchema>;

/* -------------------------------------------------------------------------- */
/* mysterybox → Mysterybox                                                    */
/* -------------------------------------------------------------------------- */
export const MYSTERYBOX_STATUSES = ["active", "sold", "cancelled"] as const;
export type MysteryboxStatus = (typeof MYSTERYBOX_STATUSES)[number];

const mysteryboxSchema = new Schema(
	{
		...legacyField, // id
		/** (new) When the seller of a paused bundle was asked to show its items. */
		askedAt: { type: Date },
		buyerId: { ref: "User", type: ObjectId }, // (new)
		closedAt: { type: Date }, // (new) sold / cancelled time
		/** (new) The seller agreed to show the items. Not true: paused, not for sale. */
		contentsShown: { type: Boolean },
		createdAt: { default: Date.now, type: Date }, // date
		message: { default: "", maxlength: 500, type: String }, // message (plain text)
		name: { maxlength: 64, required: true, trim: true, type: String }, // name
		/** Sale price in integer cents. */
		price: { min: 1, required: true, type: Number }, // price
		sellerId: { ref: "User", required: true, type: ObjectId }, // steamid → user
		sellerSteamId: { type: String }, // steamid (SteamID64)
		status: {
			default: "active",
			enum: MYSTERYBOX_STATUSES,
			required: true,
			type: String,
		}, // sold (0 → active, 1 → sold)
	},
	{ collection: "mysteryboxes", timestamps: { createdAt: false } }
);
mysteryboxSchema.plugin(legacyPlugin);
// new_mysterybox.php accepted $0, any name and message length; one box has no price.
exemptLegacy(mysteryboxSchema, {
	message: ["maxlength"],
	name: ["maxlength"],
	price: ["required", "min"],
});
mysteryboxSchema.index({ status: 1, createdAt: -1 });
mysteryboxSchema.index({ sellerId: 1, createdAt: -1 });

export const MysteryboxModel = defineModel("Mysterybox", mysteryboxSchema);
export type Mysterybox = InferSchemaType<typeof mysteryboxSchema>;

/* -------------------------------------------------------------------------- */
/* mysterybox_item → MysteryboxItem                                           */
/* -------------------------------------------------------------------------- */
const mysteryboxItemSchema = new Schema(
	{
		...legacyField, // id
		bankItemId: { ref: "BankItem", required: true, type: ObjectId }, // id_of_item → bank.id
		boxId: { ref: "Mysterybox", required: true, type: ObjectId }, // mysterybox
		createdAt: { default: Date.now, type: Date }, // date
		/** Catalog item (denormalized from the held row for display). */
		itemId: { ref: "StoreItem", type: ObjectId }, // (new; bank.item_id)
		position: { default: 0, type: Number }, // (new) order inside the box
		sellerId: { ref: "User", required: true, type: ObjectId }, // steamid → user
		steamId: { type: String }, // steamid (SteamID64)
	},
	{ collection: "mysterybox_items", versionKey: false }
);
mysteryboxItemSchema.plugin(legacyPlugin);
mysteryboxItemSchema.index({ boxId: 1, position: 1 });
mysteryboxItemSchema.index({ bankItemId: 1 });

export const MysteryboxItemModel = defineModel(
	"MysteryboxItem",
	mysteryboxItemSchema
);
export type MysteryboxItem = InferSchemaType<typeof mysteryboxItemSchema>;

/* -------------------------------------------------------------------------- */
/* trade_offer → TradeOffer                                                   */
/* -------------------------------------------------------------------------- */
export const TRADE_STATUSES = [
	"pending",
	"accepted",
	"declined",
	"cancelled",
	"expired",
	"invalid",
] as const;
export type TradeStatus = (typeof TRADE_STATUSES)[number];
/** Legacy `trade_offer.status` INT → new status (index = legacy code). */
export const LEGACY_TRADE_STATUS: Record<number, TradeStatus> = {
	0: "pending",
	1: "accepted",
	2: "declined",
	3: "cancelled",
	4: "expired",
	5: "invalid",
};
/** Offers expire 14 days after creation (legacy date + 1209600). */
export const TRADE_OFFER_TTL_MS = 1_209_600 * 1000;

const tradeOfferSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date
		endedAt: { type: Date }, // end
		expiresAt: {
			default: () => new Date(Date.now() + TRADE_OFFER_TTL_MS),
			type: Date,
		}, // (new) date + 14 days
		/** Gems the sender gives. */
		gems: { default: 0, min: 0, type: Number }, // gems
		/**
		 * Sent as a gift (new, #1351): only the sender gives items, and each
		 * one carries "Gifted by <sender>" once accepted.
		 */
		gift: { default: false, type: Boolean },
		message: { default: "", maxlength: 1000, type: String }, // message (plain text)
		/** Credits (cents) the sender gives. */
		money: { default: 0, min: 0, type: Number }, // money
		partnerGems: { default: 0, min: 0, type: Number }, // partner_gems
		partnerId: { ref: "User", required: true, type: ObjectId }, // partner → user
		/** Credits (cents) the partner gives. */
		partnerMoney: { default: 0, min: 0, type: Number }, // partner_money
		partnerSteamId: { type: String }, // partner (SteamID64)
		/** Trade post this offer was made from (new; ./trade-posts.ts). Only a tag. */
		postId: { ref: "TradePost", type: ObjectId },
		/** Idempotency-Key of the sending request (unique per sender, new). */
		requestId: { type: String },
		senderId: { ref: "User", required: true, type: ObjectId }, // steamid → user
		senderSteamId: { type: String }, // steamid (SteamID64)
		/**
		 * By inventory id: how the sender's items looked when the partner last
		 * got the offer (new). Compared when an accept names no looks.
		 */
		shownLooks: { type: Mixed },
		status: {
			default: "pending",
			enum: TRADE_STATUSES,
			required: true,
			type: String,
		}, // status (see LEGACY_TRADE_STATUS)
		/**
		 * Percent of the credits and gems that whoever receives them pays (new,
		 * #147). Fixed when the offer is sent; missing on older rows = 0.
		 */
		taxPercent: { default: 0, min: 0, type: Number },
		/** Made by the two test accounts while the feature was off (#535). */
		test: { type: Boolean },
	},
	{ collection: "trade_offers", timestamps: { createdAt: false } }
);
tradeOfferSchema.plugin(legacyPlugin);
tradeOfferSchema.index({ partnerId: 1, status: 1, createdAt: -1 });
tradeOfferSchema.index({ senderId: 1, status: 1, createdAt: -1 });
// History box: $or of both sides merged in {endedAt, _id} order.
tradeOfferSchema.index({ partnerId: 1, endedAt: -1, _id: -1 });
tradeOfferSchema.index({ senderId: 1, endedAt: -1, _id: -1 });
tradeOfferSchema.index({ status: 1, expiresAt: 1 });
// One offer per sending request: a retried send returns the first offer.
tradeOfferSchema.index(
	{ senderId: 1, requestId: 1 },
	{ partialFilterExpression: { requestId: { $gt: "" } }, unique: true }
);
// Offers made from one trade post, newest first (the post's "offers" list).
tradeOfferSchema.index(
	{ postId: 1, createdAt: -1, _id: -1 },
	{ partialFilterExpression: { postId: { $exists: true } } }
);

export const TradeOfferModel = defineModel("TradeOffer", tradeOfferSchema);
export type TradeOffer = InferSchemaType<typeof tradeOfferSchema>;

/* -------------------------------------------------------------------------- */
/* trade_item → TradeItem (legacy table had no PK)                            */
/* -------------------------------------------------------------------------- */
/** What a copy had when its offer was sent (services/market/trade-agreed.ts). */
const tradeItemAgreedSchema = new Schema(
	{
		customName: { type: String },
		customText: { type: String },
		kills: { type: Number },
		paint: { type: String },
		quantity: { type: Number },
		titleSize: { type: Number },
		wearPercent: { type: Number },
	},
	{ _id: false }
);

const tradeItemSchema = new Schema(
	{
		...legacyField, // (no legacy PK; importer may use "<trade>:<id_of_item>")
		/** (new) Compared when the offer is accepted; absent on older offers and live trades. */
		agreed: { default: undefined, type: tradeItemAgreedSchema },
		createdAt: { default: Date.now, type: Date }, // date
		inventoryItemId: {
			ref: "InventoryItem",
			required: true,
			type: ObjectId,
		}, // id_of_item → store_inventory.id
		itemId: { ref: "StoreItem", required: true, type: ObjectId }, // item_id
		ownerId: { ref: "User", required: true, type: ObjectId }, // steamid → user (side)
		ownerSteamId: { type: String }, // steamid (SteamID64)
		/** InventoryItem.serial when the offer was sent or accepted (links to the item's history). */
		serial: { type: Number }, // (new)
		tradeId: { ref: "TradeOffer", required: true, type: ObjectId }, // trade
	},
	{ collection: "trade_items", versionKey: false }
);
tradeItemSchema.plugin(legacyPlugin);
tradeItemSchema.index({ tradeId: 1, ownerId: 1 });
tradeItemSchema.index({ inventoryItemId: 1 });

export const TradeItemModel = defineModel("TradeItem", tradeItemSchema);
export type TradeItem = InferSchemaType<typeof tradeItemSchema>;

/* -------------------------------------------------------------------------- */
/* Migration map (consumed by the migrate package).                           */
/* -------------------------------------------------------------------------- */
export const marketLegacyTableMap: Record<string, LegacyTableEntry> = {
	mysterybox: {
		collection: "mysteryboxes",
		fields: {
			date: "createdAt", // unix ts → Date
			id: "legacyId",
			message: "message",
			name: "name",
			price: "price", // dollars → cents
			sold: "status", // 0 → "active", 1 → "sold"
			steamid: "sellerId", // Steam3 → User; also sellerSteamId (SteamID64)
		},
		model: "Mysterybox",
		refs: { steamid: "User" },
	},
	mysterybox_item: {
		collection: "mysterybox_items",
		fields: {
			date: "createdAt",
			id: "legacyId",
			id_of_item: "bankItemId", // bank.id → BankItem (itemId copied from the bank row)
			mysterybox: "boxId",
			steamid: "sellerId", // also steamId (SteamID64)
		},
		model: "MysteryboxItem",
		refs: {
			id_of_item: "BankItem",
			mysterybox: "Mysterybox",
			steamid: "User",
		},
	},
	store_market: {
		collection: "market_listings",
		fields: {
			id: "legacyId",
			item_id: "itemId",
			item_price: "price", // dollars → cents
			steamid: "sellerId", // also sellerSteamId; imported rows get status "active"
		},
		model: "MarketListing",
		refs: { item_id: "StoreItem", steamid: "User" },
	},
	trade_item: {
		collection: "trade_items",
		fields: {
			date: "createdAt",
			id_of_item: "inventoryItemId",
			item_id: "itemId",
			steamid: "ownerId", // also ownerSteamId
			trade: "tradeId",
		},
		model: "TradeItem",
		refs: {
			id_of_item: "InventoryItem",
			item_id: "StoreItem",
			steamid: "User",
			trade: "TradeOffer",
		},
	},
	trade_offer: {
		collection: "trade_offers",
		fields: {
			date: "createdAt", // also expiresAt = date + 14 days
			end: "endedAt", // 0 → undefined
			gems: "gems",
			id: "legacyId",
			message: "message",
			money: "money", // dollars → cents
			partner: "partnerId", // also partnerSteamId
			partner_gems: "partnerGems",
			partner_money: "partnerMoney", // dollars → cents
			status: "status", // LEGACY_TRADE_STATUS
			steamid: "senderId", // also senderSteamId
		},
		model: "TradeOffer",
		refs: { partner: "User", steamid: "User" },
	},
};
