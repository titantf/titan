// Core package: Referral (legacy `referral` table). Split out of ./core, which
// re-exports it. One row per referred user (unique), so a referral can be
// claimed once; the reward itself is paid later, once (see `status`).
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Gems paid to each side of a counted referral. */
export const REFERRAL_REWARD_GEMS = 5000;

/**
 * - `waiting`: recorded, nothing paid yet (the referred account has not shown
 *   it is real);
 * - `paid`: both sides received `rewardGems` (`paidAt` is set in the same
 *   transaction);
 * - `capped`: the referred account qualified, but the referrer was over a cap:
 *   nothing was paid;
 * - `expired`: the referred account did not qualify in time: nothing was paid;
 * - `reopened`: the referrer deleted their account while the row was waiting.
 *   It names nobody (`referrerSteamId` is ""), and the referred player can name
 *   another referrer, which makes it `waiting` again (#5713).
 *
 * Rows WITHOUT a `status` are from before the gate (legacy imports and rows
 * written while rewards were paid at sign-up): they were paid when they were
 * created and are never paid again. There is no migration: "no status" means
 * paid.
 */
export const REFERRAL_STATUSES = [
	"waiting",
	"paid",
	"capped",
	"expired",
	"reopened",
] as const;
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];

const referralSchema = new Schema(
	{
		...legacyField, // id
		/** When a waiting row was closed without a reward (capped / expired). */
		closedAt: { type: Date },
		createdAt: { default: Date.now, type: Date }, // date
		/** Set once, in the transaction that credits both sides. */
		paidAt: { type: Date },
		referredId: { ref: "User", type: ObjectId }, // steamid → user
		referredSteamId: { required: true, type: String }, // steamid (SteamID64)
		referrerId: { ref: "User", type: ObjectId }, // referrer → user
		referrerSteamId: { required: true, type: String }, // referrer (SteamID64)
		rewardGems: { default: REFERRAL_REWARD_GEMS, type: Number }, // (new) gems granted to each side
		/** No default on purpose: a missing status marks a row paid before the gate. */
		status: { enum: REFERRAL_STATUSES, type: String },
	},
	{ collection: "referrals", versionKey: false }
);
referralSchema.plugin(legacyPlugin);
referralSchema.index({ referredSteamId: 1 }, { unique: true });
referralSchema.index({ referrerSteamId: 1, createdAt: -1 });
// The referrals of a day (#2091).
referralSchema.index({ createdAt: 1 });
// The reward job walks waiting rows oldest first.
referralSchema.index(
	{ status: 1, createdAt: 1, _id: 1 },
	{ partialFilterExpression: { status: "waiting" } }
);

export const ReferralModel = defineModel("Referral", referralSchema);
export type Referral = InferSchemaType<typeof referralSchema>;
