// Work package: chemistry (Chemistry Sets, `@hype/contracts/chemistry-rules`).
//
// A Chemistry Set is a StoreItem of type "Chemistry Set" created on demand
// per (target item, rarity); its recipe says what it takes and gives. A set a
// player starts is consumed into a ChemistrySetProgress (the bench), which
// takes copies of the target until it is full and then completes once,
// granting one copy of the target in the set's rarity (a rarity variant of
// the target, `StoreItem.parentId`).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** ChemistryRecipe: what one set definition takes and gives. */
const chemistryRecipeSchema = new Schema(
	{
		/** Copies of the target the set takes (from the rule table at creation). */
		copiesNeeded: { min: 1, required: true, type: Number },
		/** Crafted rarity the set gives (Holy, Divine, Grand or Sacred). */
		rarity: { required: true, type: String },
		/** The set's own StoreItem (type "Chemistry Set"). */
		setItemId: { ref: "StoreItem", required: true, type: ObjectId },
		/** The base item the set takes and gives back in `rarity`. */
		targetItemId: { ref: "StoreItem", required: true, type: ObjectId },
	},
	{ collection: "chemistry_recipes", timestamps: true }
);
// One set definition per target and rarity, and one recipe per set item.
chemistryRecipeSchema.index({ targetItemId: 1, rarity: 1 }, { unique: true });
chemistryRecipeSchema.index({ setItemId: 1 }, { unique: true });
export const ChemistryRecipeModel = defineModel(
	"ChemistryRecipe",
	chemistryRecipeSchema
);
export type ChemistryRecipe = InferSchemaType<typeof chemistryRecipeSchema>;

export const CHEMISTRY_PROGRESS_STATUSES = [
	"active",
	"completed",
	"abandoned",
] as const;

/** ChemistrySetProgress: a started set (the bench), then its outcome. */
const chemistrySetProgressSchema = new Schema(
	{
		abandonedAt: { type: Date },
		/** Copies poured in so far (0..needed). */
		added: { default: 0, min: 0, required: true, type: Number },
		completedAt: { type: Date },
		/** The crafted copy (InventoryItem) granted on completion. */
		craftedInventoryId: { type: ObjectId },
		/** The variant definition granted on completion. */
		craftedItemId: { ref: "StoreItem", type: ObjectId },
		/** Copies the set takes (the recipe's, kept with the run). */
		needed: { min: 1, required: true, type: Number },
		rarity: { required: true, type: String },
		recipeId: { ref: "ChemistryRecipe", required: true, type: ObjectId },
		/** The set's InventoryItem id before it was started (audit). */
		setInventoryId: { required: true, type: ObjectId },
		setItemId: { ref: "StoreItem", required: true, type: ObjectId },
		startedAt: { default: () => new Date(), type: Date },
		status: {
			default: "active",
			enum: CHEMISTRY_PROGRESS_STATUSES,
			required: true,
			type: String,
		},
		steamId: { type: String },
		targetItemId: { ref: "StoreItem", required: true, type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "chemistry_set_progress", timestamps: true }
);
// One running set per player, target and rarity (a second start fails here
// even when two requests race).
chemistrySetProgressSchema.index(
	{ userId: 1, targetItemId: 1, rarity: 1 },
	{
		name: "chemistry_one_active_per_target",
		partialFilterExpression: { status: "active" },
		unique: true,
	}
);
// The player's bench and shelf (status, newest first), the staff list.
chemistrySetProgressSchema.index({ userId: 1, status: 1, _id: -1 });
chemistrySetProgressSchema.index({ status: 1, _id: -1 });
// Audit: which inventory row a run came from (the row itself is consumed
// once by a conditional delete in the start transaction).
chemistrySetProgressSchema.index({ setInventoryId: 1 });
export const ChemistrySetProgressModel = defineModel(
	"ChemistrySetProgress",
	chemistrySetProgressSchema
);
export type ChemistrySetProgress = InferSchemaType<
	typeof chemistrySetProgressSchema
>;

/**
 * ChemistryBench: one row per player, written first by every start so two
 * concurrent starts conflict (one retries and then sees the other's run).
 * That keeps the "at most N active sets" rule exact under races.
 */
const chemistryBenchSchema = new Schema(
	{
		lockedAt: { type: Date },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "chemistry_benches", timestamps: false }
);
chemistryBenchSchema.index({ userId: 1 }, { unique: true });
export const ChemistryBenchModel = defineModel(
	"ChemistryBench",
	chemistryBenchSchema
);
