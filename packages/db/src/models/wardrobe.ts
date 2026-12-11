// Work package: wardrobe (avatar cosmetics bought with credits).
//
// The catalogue is code (`@hype/contracts/wardrobe-catalog`); the database
// holds what a player owns and the item they are saving for.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/**
 * WardrobeUnlock — one owned catalogue item. Unique on (userId, itemId): the
 * exactly-once guard of an unlock (written in the same transaction as the
 * credit debit, whose ledger ref is this row's id). `requestId` is the
 * request's Idempotency-Key, so a retry of the same attempt replays it.
 */
const wardrobeUnlockSchema = new Schema(
	{
		createdAt: { default: Date.now, immutable: true, type: Date },
		itemId: { required: true, type: String },
		/** Credits (cents) paid. */
		priceCents: { required: true, type: Number },
		requestId: { type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "wardrobe_unlocks", versionKey: false }
);
wardrobeUnlockSchema.index({ userId: 1, itemId: 1 }, { unique: true });

export const WardrobeUnlockModel = defineModel(
	"WardrobeUnlock",
	wardrobeUnlockSchema
);
export type WardrobeUnlock = InferSchemaType<typeof wardrobeUnlockSchema>;

/** WardrobeGoal — the item a player pinned as the one they are saving for. */
const wardrobeGoalSchema = new Schema(
	{
		itemId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "wardrobe_goals", timestamps: true, versionKey: false }
);
wardrobeGoalSchema.index({ userId: 1 }, { unique: true });

export const WardrobeGoalModel = defineModel(
	"WardrobeGoal",
	wardrobeGoalSchema
);
export type WardrobeGoal = InferSchemaType<typeof wardrobeGoalSchema>;
