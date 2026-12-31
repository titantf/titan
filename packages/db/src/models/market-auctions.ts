// Work package: market (the auction house, #535).
//
// An active auction holds two things: the seller's item (a held row, see
// services/inventory/holds.ts, `lockRef.refType` "Auction") and the leading
// bid. The credits it holds are exactly `currentBid` while it is active and has
// a leader: they left the leader's balance with the bid, an outbid leader gets
// them back in the transaction of the higher bid, and the close pays them to
// the seller. Credits are integer cents. The rules and the numbers are in
// @hype/contracts/auction-rules.
//
// An auction of Titan itself (#244) has `createdById` instead of a seller and
// holds no item: the winner's copy is made in the transaction that ends it, so
// an auction without a winner leaves nothing behind. Its winning bid is paid to
// nobody. It is `active` from the moment staff put it up; while `startedAt`
// lies ahead it takes no bids.
import { AUCTION_STATUSES } from "@hype/contracts/auction-rules";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const marketAuctionSchema = new Schema(
	{
		/** Bids placed. Every write is conditional on it, so no bid is lost. */
		bidCount: { default: 0, min: 0, required: true, type: Number },
		/** Different players who bid; the next new one gets this number + 1. */
		bidderCount: { default: 0, min: 0, required: true, type: Number },
		/** "Buy now" price; a bid that reaches it wins at once. */
		buyout: { min: 1, type: Number },
		/** The item's price cap (2× shop price) at the start; unset without one. */
		cap: { min: 1, type: Number },
		closedAt: { type: Date },
		/** Titan's own auction: the staff member who put it up. */
		createdById: { ref: "User", type: ObjectId },
		/** The leading bid. Held while the auction is active. */
		currentBid: { min: 1, type: Number },
		durationMs: { min: 1, required: true, type: Number },
		/** The current end, late-bid extensions included. */
		endsAt: { required: true, type: Date },
		/** Times a late bid moved the end. */
		extensions: { default: 0, min: 0, required: true, type: Number },
		/** Fee kept from the seller of a sale (0 while the market has no fee). */
		fee: { min: 0, type: Number },
		/** The held copy. Its row stays after the close, so the page can show it. */
		heldItemId: { ref: "BankItem", type: ObjectId },
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		/** Number of the leading bidder, the only thing other players see. */
		leader: { min: 1, type: Number },
		leaderId: { ref: "User", type: ObjectId },
		leaderSteamId: { type: String },
		/** Percent of its durability the held weapon had left at the leading bid. */
		leaderWear: { min: 0, type: Number },
		/** The player who started it; unset for an auction of Titan itself. */
		sellerId: { ref: "User", type: ObjectId },
		sellerSteamId: { type: String },
		/** The start. No bids before it. */
		startedAt: { required: true, type: Date },
		startPrice: { min: 1, required: true, type: Number },
		status: {
			default: "active",
			enum: AUCTION_STATUSES,
			required: true,
			type: String,
		},
		/** Made by the two test accounts while the feature was off (#535). */
		test: { type: Boolean },
		winnerId: { ref: "User", type: ObjectId },
	},
	{ collection: "market_auctions", timestamps: true, versionKey: false }
);
// A player's auction always has its seller and its held item.
marketAuctionSchema.pre("validate", function refuseHalfAnAuction() {
	if (!(this.createdById || (this.sellerId && this.heldItemId))) {
		this.invalidate("sellerId", "An auction needs a seller and a held item");
	}
});
// The auction house (running ones, the next to end first) and the close job.
marketAuctionSchema.index({ status: 1, endsAt: 1, _id: 1 });
// A seller's auctions: shelves in use, "My auctions", account deletion, bans.
marketAuctionSchema.index({ sellerId: 1, status: 1, endsAt: -1 });
// Auctions a player leads: account deletion, bans.
marketAuctionSchema.index({ leaderId: 1, status: 1 });
marketAuctionSchema.index({ winnerId: 1 }, { sparse: true });
// Titan's own auctions, the newest start first: the staff page.
marketAuctionSchema.index(
	{ startedAt: -1, _id: -1 },
	{ partialFilterExpression: { createdById: { $exists: true } } }
);

export const MarketAuctionModel = defineModel(
	"MarketAuction",
	marketAuctionSchema
);
export type MarketAuction = InferSchemaType<typeof marketAuctionSchema>;

/* -------------------------------------------------------------------------- */
/* MarketAuctionBid: one row per bid, written in the transaction of the bid.  */
/* Append-only: the bid history of the page and the audit trail.              */
/* -------------------------------------------------------------------------- */
const marketAuctionBidSchema = new Schema(
	{
		/** What the bid is worth: never above the bid that wins at once. */
		amount: { min: 1, required: true, type: Number },
		at: { required: true, type: Date },
		auctionId: { ref: "MarketAuction", required: true, type: ObjectId },
		/** Number of the bidder in this auction, from 1, by first bid. */
		bidder: { min: 1, required: true, type: Number },
		/** A late bid: the end it moved the auction to. */
		extendedTo: { type: Date },
		/** Which bid of the auction, from 1. */
		seq: { min: 1, required: true, type: Number },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{
		collection: "market_auction_bids",
		timestamps: { createdAt: true, updatedAt: false },
		versionKey: false,
	}
);
// The history of one auction, newest first. Unique: two bids cannot both be
// the same step of an auction.
marketAuctionBidSchema.index({ auctionId: 1, seq: -1 }, { unique: true });
// A player's bids: "My bids", their number and highest bid in an auction.
marketAuctionBidSchema.index({ userId: 1, auctionId: 1, amount: -1 });
marketAuctionBidSchema.index({ userId: 1, at: -1 });

export const MarketAuctionBidModel = defineModel(
	"MarketAuctionBid",
	marketAuctionBidSchema
);
export type MarketAuctionBid = InferSchemaType<typeof marketAuctionBidSchema>;
