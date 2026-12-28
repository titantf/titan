// Work package: commerce. Reward tickets (new, no legacy table).
//
// Players earn tickets when staff approve one of their reports or accept one
// of their workshop items, and spend them only on Titan+ time. Tickets have no
// cash value: they never turn into gems, credits or metal.
//
// The balance is `Profile.tickets` and every change is a row of the shared
// ledger (lib/wallet.ts, #1827).
//
// - RewardTicketEntry: the tickets' own ledger from before #1827. Its rows move
//   into the shared ledger once (`movedAt`); nothing writes new ones.
// - RewardTicketGrant: one row per approved source (report ticket or workshop
//   submission). The unique `{ source, sourceId }` key makes approving the
//   same thing twice grant once; `active` flips back on a reversal.
// - RewardTicketSettings: the one settings row staff edit in the admin panel.
//   Defaults and limits live in `@hype/contracts/reward-tickets`.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { Mixed, ObjectId } = Schema.Types;

/** The one settings row (`key`). */
export const REWARD_TICKET_SETTINGS_KEY = "tickets";

export const REWARD_TICKET_SOURCES = ["report", "workshop"] as const;
export type RewardTicketSource = (typeof REWARD_TICKET_SOURCES)[number];

export const REWARD_TICKET_REASONS = [
	"report.approved",
	"report.reversed",
	"workshop.accepted",
	"workshop.reversed",
	"staff.grant",
	"staff.remove",
	"redeem.plus",
] as const;
export type RewardTicketReason = (typeof REWARD_TICKET_REASONS)[number];

const rewardTicketEntrySchema = new Schema(
	{
		/** Staff member behind an approval, reversal or adjustment. */
		actorId: { default: null, ref: "User", type: ObjectId },
		balanceAfter: { min: 0, required: true, type: Number },
		createdAt: { default: Date.now, immutable: true, type: Date },
		/** Signed change actually applied to the balance. */
		delta: { required: true, type: Number },
		meta: { default: null, type: Mixed },
		/** When the row moved into `ledger_entries`; null: still to move. */
		movedAt: { default: null, type: Date },
		/** Staff reason (adjustments, reversals). */
		note: { default: "", maxlength: 500, type: String },
		reason: { enum: REWARD_TICKET_REASONS, required: true, type: String },
		refId: { default: null, type: String },
		refType: { default: null, type: String },
		/**
		 * Tickets a clawback could not take because the balance was already
		 * spent (the balance never goes below 0).
		 */
		shortfall: { default: 0, min: 0, type: Number },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "reward_ticket_entries", versionKey: false }
);
rewardTicketEntrySchema.index({ userId: 1, createdAt: -1, _id: -1 });

export const RewardTicketEntryModel = defineModel(
	"RewardTicketEntry",
	rewardTicketEntrySchema
);
export type RewardTicketEntry = InferSchemaType<typeof rewardTicketEntrySchema>;

const rewardTicketGrantSchema = new Schema(
	{
		active: { default: false, type: Boolean },
		/** Tickets credited by the latest approval. */
		amount: { default: 0, min: 0, type: Number },
		approvedAt: { default: null, type: Date },
		approvedBy: { default: null, ref: "User", type: ObjectId },
		/**
		 * Tickets of a reversed approval the player had already spent, so they
		 * were not taken back. A new approval pays only what is above them.
		 */
		kept: { default: 0, min: 0, type: Number },
		reversedAt: { default: null, type: Date },
		reversedBy: { default: null, ref: "User", type: ObjectId },
		source: { enum: REWARD_TICKET_SOURCES, required: true, type: String },
		/** Support ticket number or workshop submission id, as a string. */
		sourceId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "reward_ticket_grants", timestamps: true }
);
rewardTicketGrantSchema.index({ source: 1, sourceId: 1 }, { unique: true });

export const RewardTicketGrantModel = defineModel(
	"RewardTicketGrant",
	rewardTicketGrantSchema
);
export type RewardTicketGrant = InferSchemaType<typeof rewardTicketGrantSchema>;

const rewardTicketSettingsSchema = new Schema(
	{
		key: { default: REWARD_TICKET_SETTINGS_KEY, type: String, unique: true },
		/** Tickets per approved report. */
		perReport: { min: 0, required: true, type: Number },
		/** Tickets per accepted workshop item. */
		perWorkshop: { min: 0, required: true, type: Number },
		/** Tickets one Titan+ redemption costs. */
		redeemCost: { min: 1, required: true, type: Number },
		/** Days of Titan+ one redemption gives. */
		redeemDays: { min: 1, required: true, type: Number },
		updatedBy: { default: null, ref: "User", type: ObjectId },
	},
	{ collection: "reward_ticket_settings", timestamps: true }
);

export const RewardTicketSettingsModel = defineModel(
	"RewardTicketSettings",
	rewardTicketSettingsSchema
);
export type RewardTicketSettings = InferSchemaType<
	typeof rewardTicketSettingsSchema
>;
