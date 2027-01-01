// Achievement tiers a player has reached (#343).
//
// AchievementTier: one row per player, achievement and tier, ever. The site
// works out where a coin stands from live numbers; these rows only remember
// which tiers it has dealt with, so each one is told once. A row is never
// taken away: a number that drops and climbs again tells nothing twice. The
// first look at a player writes what they already had without a word.
// The Contractor coin also never goes below the best tier noted here (#6324).
// Written only by apps/server/src/services/achievements/tiers.ts.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const achievementTierSchema = new Schema(
	{
		/** The achievement id (`@hype/contracts/achievements`). */
		achievement: { required: true, type: String },
		markedAt: { required: true, type: Date },
		/** 0 Bronze to 3 Australium; -1: looked at, no coin yet. */
		tier: { max: 3, min: -1, required: true, type: Number },
		/** Whether the player got a notification for it. */
		told: { required: true, type: Boolean },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "achievement_tiers", versionKey: false }
);
// One row per player, achievement and tier; also reads a player's rows.
achievementTierSchema.index(
	{ userId: 1, achievement: 1, tier: 1 },
	{ name: "achievement_tiers_user_tier_unique", unique: true }
);

export const AchievementTierModel = defineModel(
	"AchievementTier",
	achievementTierSchema
);
export type AchievementTier = InferSchemaType<typeof achievementTierSchema>;
