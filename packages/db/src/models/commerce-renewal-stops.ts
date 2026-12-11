// Work package: commerce. Renewal stops (new, no legacy table).
//
// A banned player cannot sign in, so they cannot reach Billing to cancel a
// card subscription. A ban therefore asks for every Titan+ subscription of
// the player that would renew while the ban is still in force to end at the
// end of the period already paid (no revoke, no refund). A ban that ends
// before a period does leaves that subscription alone: the player can sign
// in and cancel it. The ban writes one row per player here, in the same
// transaction as the Ban row, and never calls Polar itself; the server job
// `commerce-stop-banned-renewals` tells Polar and retries until Polar
// answers. Nothing undoes a stop: an unban leaves the row and the
// subscription alone.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Why a stop was asked for (one reason today). */
export const RENEWAL_STOP_REASONS = ["ban"] as const;

/** Pending while Polar still has to be told; done once every subscription is set to end. */
export const RENEWAL_STOP_STATUSES = ["pending", "done"] as const;

/**
 * What a stop found per subscription: set to end now, already set to end
 * (or already ended), unknown to Polar, or left renewing because the ban ends
 * before the period does.
 */
export const RENEWAL_STOP_OUTCOMES = [
	"set_to_end",
	"already_ending",
	"gone",
	"not_needed",
] as const;

const renewalStopSubscriptionSchema = new Schema(
	{
		currentPeriodEnd: { type: Date },
		outcome: { enum: RENEWAL_STOP_OUTCOMES, required: true, type: String },
		polarSubscriptionId: { required: true, type: String },
	},
	{ _id: false }
);

const renewalStopSchema = new Schema(
	{
		/** Attempts since the last request (each claim counts one). */
		attempts: { default: 0, type: Number },
		/**
		 * When the player's ban ends, as recorded with the last request (the
		 * longest ban in force then); null for a permanent ban.
		 */
		banEndsAt: { default: null, type: Date },
		/** The ban that asked last (none when the backstop sweep found the ban). */
		banId: { ref: "Ban", type: ObjectId },
		doneAt: { type: Date },
		lastError: { type: String },
		/** Due time of the next attempt (also the claim lease while one runs). */
		nextAttemptAt: { required: true, type: Date },
		reason: { enum: RENEWAL_STOP_REASONS, required: true, type: String },
		/** Moves on every new request; a run only closes the request it read. */
		requestedAt: { required: true, type: Date },
		status: { enum: RENEWAL_STOP_STATUSES, required: true, type: String },
		/** Outcome per subscription of the last successful run. */
		subscriptions: { default: [], type: [renewalStopSubscriptionSchema] },
		userId: { ref: "User", required: true, type: ObjectId, unique: true },
	},
	{ collection: "renewal_stops", timestamps: true }
);
renewalStopSchema.index({ nextAttemptAt: 1, status: 1 });

export const RenewalStopModel = defineModel("RenewalStop", renewalStopSchema);
export type RenewalStop = InferSchemaType<typeof renewalStopSchema>;
