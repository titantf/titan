// Work package: market (live trades, #535).
//
// One row is one table of two players. `state` is the trade as the rules in
// @hype/contracts/live-trade-machine keep it; nothing on the table is held.
// When both confirm, one transaction ends the table, writes the finished trade
// as a trade offer with the SAME id and swaps what is on it, so the history,
// the item history and the trade tax work as for any trade offer.
//
// Every change of the table is conditional on `rev` and raises it: of two
// presses at the same moment the second is applied to the result of the first.
import type { TradeState } from "@hype/contracts/live-trade-rules";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** A closed table (its chat included) is kept this long, for reports. */
export const LIVE_TRADE_KEPT_DAYS = 90;

const liveTradeMessageSchema = new Schema(
	{
		at: { required: true, type: Number },
		id: { required: true, type: String },
		seat: { enum: ["red", "blu"], required: true, type: String },
		text: { maxlength: 1000, required: true, type: String },
	},
	{ _id: false }
);

const liveTradeSchema = new Schema(
	{
		/** The invited player. */
		bluId: { ref: "User", required: true, type: ObjectId },
		createdAt: { default: Date.now, type: Date },
		endedAt: { type: Date },
		/**
		 * How each item looked when it was last compared, by inventory id: an
		 * item changed on the table takes Ready away from both.
		 */
		looks: { default: {}, type: Schema.Types.Mixed },
		/** The newest chat lines, oldest first. */
		messages: { default: [], type: [liveTradeMessageSchema] },
		/** False once the trade is completed or ended. */
		open: { default: true, required: true, type: Boolean },
		/** The player who sent the invite. */
		redId: { ref: "User", required: true, type: ObjectId },
		rev: { default: 0, required: true, type: Number },
		/**
		 * Who has a seat: only the inviter until the invite is accepted, so an
		 * invite keeps nobody from another table. Empty once the table closed.
		 */
		seatedIds: { default: [], type: [ObjectId] },
		/** When each player's page last reported. It does not raise `rev`. */
		seen: {
			blu: { required: true, type: Date },
			red: { required: true, type: Date },
		},
		state: { required: true, type: Schema.Types.Mixed },
		/** The trade tax both players see (#147). */
		taxPercent: { default: 0, min: 0, required: true, type: Number },
		/** Made by the two test accounts while the feature was off (#535). */
		test: { type: Boolean },
	},
	{
		collection: "live_trades",
		minimize: false,
		timestamps: { createdAt: false, updatedAt: true },
		versionKey: false,
	}
);
// One open table per player: the database refuses the second seat.
liveTradeSchema.index(
	{ seatedIds: 1 },
	{ partialFilterExpression: { open: true }, unique: true }
);
// The invites a player got, and how often one player asked another.
liveTradeSchema.index({ bluId: 1, open: 1, createdAt: -1 });
liveTradeSchema.index({ redId: 1, bluId: 1, createdAt: -1 });
// Tables the clean-up looks at.
liveTradeSchema.index({ open: 1, _id: 1 });
liveTradeSchema.index(
	{ endedAt: 1 },
	{ expireAfterSeconds: LIVE_TRADE_KEPT_DAYS * 86_400 }
);

export const LiveTradeModel = defineModel("LiveTrade", liveTradeSchema);
export type LiveTrade = Omit<
	InferSchemaType<typeof liveTradeSchema>,
	"state"
> & { state: TradeState };
