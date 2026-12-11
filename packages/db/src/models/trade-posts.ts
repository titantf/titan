// Work package: market. Trade posts (the "has / wants" board under
// /market/posts, a tf2outpost-style replacement for selling in game chat).
//
// A post holds nothing: `has.inventoryItemId` only points at inventory rows,
// which stay in the inventory and are checked again on every read. Credits
// are integer cents. Value moves only through a TradeOffer tagged with
// `postId` (./market.ts).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

export const TRADE_POST_STATUS_VALUES = ["open", "closed", "traded"] as const;
export const TRADE_POST_CLOSE_REASON_VALUES = [
	"owner",
	"expired",
	"items_gone",
	"staff",
] as const;
export const TRADE_POST_WANT_KIND_VALUES = [
	"item",
	"credits",
	"gems",
	"offers",
] as const;

const hasItemSchema = new Schema(
	{
		inventoryItemId: { ref: "InventoryItem", required: true, type: ObjectId },
		/** Catalogue item, kept so the tile still shows after the item left. */
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
	},
	{ _id: false }
);

const wantSchema = new Schema(
	{
		/** Cents for credits, a count for gems. */
		amount: { min: 0, type: Number },
		itemId: { ref: "StoreItem", type: ObjectId },
		kind: { enum: TRADE_POST_WANT_KIND_VALUES, required: true, type: String },
	},
	{ _id: false }
);

const tradePostSchema = new Schema(
	{
		/** Others may open a trade offer from this post (per-post opt-in). */
		allowOffers: { default: true, type: Boolean },
		bumpCount: { default: 0, min: 0, type: Number },
		/** Board order. Set on create and on every bump. */
		bumpedAt: { default: Date.now, required: true, type: Date },
		closedAt: { type: Date },
		/** Staff member who closed the post (closedReason "staff"). */
		closedById: { ref: "User", type: ObjectId },
		closedReason: { enum: TRADE_POST_CLOSE_REASON_VALUES, type: String },
		/** Short share code (`/market/posts/<code>`), unique. */
		code: { required: true, type: String },
		/** bumpedAt + 14 days: the sweep closes the post after it. */
		expiresAt: { required: true, type: Date },
		has: { default: [], type: [hasItemSchema] },
		/** Credits (cents) the poster says they have. Not held. */
		hasCredits: { default: 0, min: 0, type: Number },
		hasGems: { default: 0, min: 0, type: Number },
		/** Catalogue ids of the Has items (board filter). */
		hasItemIds: { default: [], type: [ObjectId] },
		/** Qualities of the Has items (board filter). */
		hasQualities: { default: [], type: [String] },
		/** hasItemIds + wantItemIds (name search, item pages). */
		itemIds: { default: [], type: [ObjectId] },
		notes: { default: "", maxlength: 500, type: String },
		/**
		 * 0..9 while the post is open, unset once it closes. The unique index
		 * below makes "10 open posts per player" hold under concurrent creates.
		 */
		slot: { max: 9, min: 0, type: Number },
		/** Why staff closed it (shown to the owner). */
		staffReason: { maxlength: 500, type: String },
		status: {
			default: "open",
			enum: TRADE_POST_STATUS_VALUES,
			required: true,
			type: String,
		},
		steamId: { type: String }, // poster (denormalized SteamID64)
		/** The accepted offer that marked the post traded. */
		tradedOfferId: { ref: "TradeOffer", type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId },
		/** Catalogue ids of the wanted items (board filter, "posts I can fulfil"). */
		wantItemIds: { default: [], type: [ObjectId] },
		wants: { default: [], type: [wantSchema] },
	},
	{ collection: "trade_posts", timestamps: true }
);
tradePostSchema.index({ code: 1 }, { unique: true });
// At most one open post per (player, slot): the 10 open posts limit.
tradePostSchema.index(
	{ userId: 1, slot: 1 },
	{ partialFilterExpression: { slot: { $exists: true } }, unique: true }
);
// Board, recently bumped first / newest first.
tradePostSchema.index({ status: 1, bumpedAt: -1, _id: -1 });
tradePostSchema.index({ status: 1, createdAt: -1, _id: -1 });
// Board filters (multikey), in bump order.
tradePostSchema.index({ status: 1, itemIds: 1, bumpedAt: -1, _id: -1 });
tradePostSchema.index({ status: 1, hasItemIds: 1, bumpedAt: -1, _id: -1 });
tradePostSchema.index({ status: 1, wantItemIds: 1, bumpedAt: -1, _id: -1 });
tradePostSchema.index({ status: 1, hasQualities: 1, bumpedAt: -1, _id: -1 });
// A player's posts: profile strip, "My posts", limits, the game broadcast.
tradePostSchema.index({ userId: 1, status: 1, bumpedAt: -1, _id: -1 });
tradePostSchema.index({ userId: 1, createdAt: -1, _id: -1 });
tradePostSchema.index({ steamId: 1, status: 1, bumpedAt: -1, _id: -1 });
// Sweep: open posts past their expiry, and the walk over open posts in _id order.
tradePostSchema.index({ status: 1, expiresAt: 1 });
tradePostSchema.index({ status: 1, _id: 1 });

export const TradePostModel = defineModel("TradePost", tradePostSchema);
export type TradePostDoc = InferSchemaType<typeof tradePostSchema>;
