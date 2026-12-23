// Work package: player-contracts (paid jobs players design in the Workshop).
//
// A player contract is a `Contract` row (kind "player", served to the game
// exactly like a staff contract) plus a `PlayerContract` document that owns
// its money: the author pays the pool and the listing fee up front, the pool
// sits in `escrowCents` and only ever leaves it through a conditional `$gte`
// decrement (a payout to a completer or a refund to the author), each inside
// the transaction that flips the state it pays for.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Lifecycle (packages/contracts player-contract-rules PLAYER_CONTRACT_STATUSES). */
export const PLAYER_CONTRACT_DB_STATUSES = [
	"pending",
	"live",
	"ended",
	"cancelled",
	"rejected",
	"taken_down",
] as const;

/** One item of a reward: what each completion pays (#1496). */
const itemRewardSchema = new Schema(
	{
		itemId: { ref: "StoreItem", required: true, type: ObjectId },
		quantity: { min: 1, required: true, type: Number },
	},
	{ _id: false }
);

const playerContractSchema = new Schema(
	{
		authorId: { ref: "User", required: true, type: ObjectId },
		/** Display name at creation (sanitized); also GameContractMeta.author. */
		authorName: { default: "", type: String },
		authorSteamId: { required: true, type: String },
		/** Set when the contract left `live` (end, cancel, takedown). */
		closedAt: { type: Date },
		/** One player contract per Contract row. */
		contractId: {
			ref: "Contract",
			required: true,
			type: ObjectId,
			unique: true,
		},
		/** Paid completions (= PlayerContractPayout rows). */
		completions: { default: 0, min: 0, type: Number },
		description: { default: "", type: String },
		durationDays: { required: true, type: Number },
		endsAt: { type: Date },
		/** Unpaid pool. Only ever decreases (payout or refund, `$gte` guarded). */
		escrowCents: { min: 0, required: true, type: Number },
		feeCents: { min: 0, required: true, type: Number },
		/** Fee given back (rejections only: review timeout or staff reject). */
		feeRefundedCents: { default: 0, min: 0, type: Number },
		itemRewards: { default: [], type: [itemRewardSchema] },
		/**
		 * True: `itemRewards` are the author's own copies, held as BankItem rows
		 * (lockRef PlayerContract) for every slot. False: staff gave them, so
		 * each is created when it is paid.
		 */
		itemsHeld: { default: false, type: Boolean },
		/** Held copies that went back to the author when it was settled. */
		itemsReturned: { default: 0, min: 0, type: Number },
		name: { required: true, type: String },
		paidCents: { default: 0, min: 0, type: Number },
		poolCents: { min: 0, required: true, type: Number },
		publishedAt: { type: Date },
		refundedCents: { default: 0, min: 0, type: Number },
		review: {
			reason: { default: "", type: String },
			reviewedAt: { type: Date },
			reviewerId: { ref: "User", type: ObjectId },
			reviewerName: { default: "", type: String },
		},
		/** Bumped by every write that changes slots, so concurrent ones conflict. */
		rev: { default: 0, type: Number },
		rewardCents: { min: 0, required: true, type: Number },
		runLimitHours: { required: true, type: Number },
		/** Set once the unpaid escrow and items went back to the author (terminal). */
		settledAt: { type: Date },
		slots: { required: true, type: Number },
		status: {
			enum: PLAYER_CONTRACT_DB_STATUSES,
			required: true,
			type: String,
		},
	},
	{ collection: "player_contracts", timestamps: true }
);
playerContractSchema.index({ status: 1, createdAt: -1 });
playerContractSchema.index({ authorId: 1, createdAt: -1 });
playerContractSchema.index({ status: 1, endsAt: 1 });

export const PlayerContractModel = defineModel(
	"PlayerContract",
	playerContractSchema
);
export type PlayerContract = InferSchemaType<typeof playerContractSchema>;

/* -------------------------------------------------------------------------- */
/* PlayerContractPayout: one row per paid completion. The unique indexes make  */
/* a second payout for the same run, or to the same player, impossible.        */
/* -------------------------------------------------------------------------- */
const playerContractPayoutSchema = new Schema(
	{
		authorId: { ref: "User", required: true, type: ObjectId },
		cents: { min: 0, required: true, type: Number },
		completerId: { ref: "User", required: true, type: ObjectId },
		completerSteamId: { required: true, type: String },
		itemRewards: { default: [], type: [itemRewardSchema] },
		paidAt: { required: true, type: Date },
		playerContractId: {
			ref: "PlayerContract",
			required: true,
			type: ObjectId,
		},
		runId: { ref: "ContractRun", required: true, type: ObjectId },
	},
	{ collection: "player_contract_payouts", versionKey: false }
);
playerContractPayoutSchema.index({ runId: 1 }, { unique: true });
playerContractPayoutSchema.index(
	{ playerContractId: 1, completerId: 1 },
	{ unique: true }
);
playerContractPayoutSchema.index({ authorId: 1, completerId: 1, paidAt: -1 });

export const PlayerContractPayoutModel = defineModel(
	"PlayerContractPayout",
	playerContractPayoutSchema
);
export type PlayerContractPayout = InferSchemaType<
	typeof playerContractPayoutSchema
>;

/* -------------------------------------------------------------------------- */
/* PlayerContractAuthor: one row per author, written first by every create so  */
/* two creates of one author conflict and run one after the other (the open    */
/* and daily limits are counted inside that serialised transaction).           */
/* -------------------------------------------------------------------------- */
const playerContractAuthorSchema = new Schema(
	{
		rev: { default: 0, type: Number },
		userId: { ref: "User", required: true, type: ObjectId, unique: true },
	},
	{ collection: "player_contract_authors", timestamps: true }
);

export const PlayerContractAuthorModel = defineModel(
	"PlayerContractAuthor",
	playerContractAuthorSchema
);
