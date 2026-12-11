// Work package: commerce. Banned charges (new, no legacy table).
//
// The backstop behind renewal stops (./commerce-renewal-stops): when Polar
// tells us, through its webhook, that it charged a player who is banned (a
// paid order, a Titan+ renewal) or that a banned player's subscription is
// active and set to renew, the webhook writes one row here and tells every
// admin. The row flags the charge for a refund and the subscription for a
// cancel; staff do both in Polar. The webhook never calls Polar itself, and
// the job commerce-stop-banned-renewals alerts while rows stay open.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** What staff should do in Polar: refund the order, cancel the subscription. */
export const BANNED_CHARGE_ACTIONS = ["refund", "cancel"] as const;

/** Open until staff have refunded / cancelled in Polar (or decided not to). */
export const BANNED_CHARGE_STATUSES = ["open", "resolved"] as const;

/** The webhook event that found the charge. */
export const BANNED_CHARGE_SOURCES = ["order.paid", "subscription"] as const;

const bannedChargeSchema = new Schema(
	{
		actions: {
			default: [],
			type: [{ enum: BANNED_CHARGE_ACTIONS, type: String }],
		},
		amountCents: { default: 0, type: Number },
		/** When the ban ends, as mirrored on the user; null when permanent. */
		banEndsAt: { default: null, type: Date },
		billingReason: { default: "", type: String },
		currency: { default: "", type: String },
		/** One row per webhook fact: `order:<id>` or `subscription:<id>:<period end>`. */
		key: { required: true, type: String, unique: true },
		polarOrderId: { type: String },
		polarSubscriptionId: { type: String },
		resolvedAt: { type: Date },
		resolvedById: { ref: "User", type: ObjectId },
		source: { enum: BANNED_CHARGE_SOURCES, required: true, type: String },
		status: {
			default: "open",
			enum: BANNED_CHARGE_STATUSES,
			required: true,
			type: String,
		},
		userId: { index: true, ref: "User", required: true, type: ObjectId },
	},
	{ collection: "banned_charges", timestamps: true }
);
bannedChargeSchema.index({ status: 1, createdAt: 1 });

export const BannedChargeModel = defineModel(
	"BannedCharge",
	bannedChargeSchema
);
export type BannedCharge = InferSchemaType<typeof bannedChargeSchema>;
