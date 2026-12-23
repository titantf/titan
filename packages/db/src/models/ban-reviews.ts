// Work package: admin. Ban reviews (new, no legacy table).
//
// - BanReview: one staff vote on a ban. Opened for long website bans, ban
//   appeals and requests to lift someone else's ban (apps/server/src/services/
//   admin/ban-reviews.ts). The voters and the votes needed are fixed when the
//   case opens, so later settings or staff changes never move a running vote.
//   At most one open case per player (partial unique index).
// - BanReviewSettings: the one settings row root edits. Defaults and limits
//   live in `@hype/contracts/ban-reviews`.
import {
	BAN_REVIEW_CHOICES,
	BAN_REVIEW_KINDS,
	BAN_REVIEW_OUTCOMES,
	BAN_REVIEW_STATUSES,
} from "@hype/contracts/ban-reviews";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** The one settings row (`key`). */
export const BAN_REVIEW_SETTINGS_KEY = "ban-reviews";

const banReviewVoteSchema = new Schema(
	{
		choice: { enum: BAN_REVIEW_CHOICES, required: true, type: String },
		createdAt: { default: Date.now, type: Date },
		/** With `lift`: the voter called the ban false (#221). */
		falseBan: { default: null, type: Boolean },
		reason: { maxlength: 1000, required: true, type: String },
		voterId: { ref: "User", required: true, type: ObjectId },
	},
	{ _id: false }
);

const banReviewSchema = new Schema(
	{
		/** The ban the case is about (latest active row when it opened). */
		banId: { default: null, ref: "Ban", type: ObjectId },
		banExpiresAt: { default: null, type: Date },
		bannedById: { default: null, ref: "User", type: ObjectId },
		banPermanent: { default: false, type: Boolean },
		banReason: { default: "", maxlength: 500, type: String },
		/** Root's or the system's note on how it ended. */
		closingNote: { default: null, maxlength: 1000, type: String },
		decidedAt: { default: null, type: Date },
		/** Root (override) or the voter whose vote settled it; null for the system. */
		decidedById: { default: null, ref: "User", type: ObjectId },
		/** Past this, root is told the vote has stalled. */
		dueAt: { required: true, type: Date },
		/** Staff who may vote (all staff but the issuer, the requester and the player). */
		eligibleIds: { default: [], type: [ObjectId] },
		escalatedAt: { default: null, type: Date },
		/** Lifted as a false ban: the issuer got a strike (#221). Null unless lifted. */
		falseBan: { default: null, type: Boolean },
		kind: { enum: BAN_REVIEW_KINDS, required: true, type: String },
		/** When the case opened (the vote covers bans issued up to then). */
		openedAt: { required: true, type: Date },
		outcome: {
			default: null,
			enum: [...BAN_REVIEW_OUTCOMES, null],
			type: String,
		},
		override: { default: false, type: Boolean },
		/** The player's name when the case opened (for messages). */
		playerName: { default: "", maxlength: 200, type: String },
		remindedAt: { default: null, type: Date },
		/** Staff member who asked for an unban; null for bans and appeals. */
		requestedById: { default: null, ref: "User", type: ObjectId },
		requestReason: { default: null, maxlength: 4000, type: String },
		/** Votes one side needs, fixed at open. */
		required: { min: 0, required: true, type: Number },
		status: {
			default: "open",
			enum: BAN_REVIEW_STATUSES,
			required: true,
			type: String,
		},
		steamId: { default: null, type: String },
		/** Appeal ticket number, when the player appealed. */
		ticketNumber: { default: null, type: Number },
		userId: { ref: "User", required: true, type: ObjectId },
		votes: { default: [], type: [banReviewVoteSchema] },
	},
	{ collection: "ban_reviews", timestamps: true }
);
banReviewSchema.index(
	{ userId: 1 },
	{ partialFilterExpression: { status: "open" }, unique: true }
);
banReviewSchema.index({ status: 1, openedAt: -1 });
banReviewSchema.index({ ticketNumber: 1 }, { sparse: true });

export const BanReviewModel = defineModel("BanReview", banReviewSchema);
export type BanReview = InferSchemaType<typeof banReviewSchema>;

const banReviewSettingsSchema = new Schema(
	{
		key: { default: BAN_REVIEW_SETTINGS_KEY, type: String, unique: true },
		minimum: { min: 1, required: true, type: Number },
		percent: { max: 100, min: 1, required: true, type: Number },
		reviewMinDays: { min: 1, required: true, type: Number },
		updatedBy: { default: null, ref: "User", type: ObjectId },
	},
	{ collection: "ban_review_settings", timestamps: true }
);

export const BanReviewSettingsModel = defineModel(
	"BanReviewSettings",
	banReviewSettingsSchema
);
