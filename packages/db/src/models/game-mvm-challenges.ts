// Game domain models: MvM mission challenges (#934 Machine Attacks, #950 30
// Waves), owned by the presentation-gamemodes game domain.
//
// The old checklist, kept only as the record of what was finished before the
// goals became steps of normal challenge packs (#1482). Nothing adds rows any
// more: `movedAt` says when a row was carried over to `user_challenges`
// (services/challenges/mvm-carry-over.ts).
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const gameMvmChallengeSchema = new Schema(
	{
		challenge: { required: true, type: String },
		count: { default: 0, min: 0, type: Number },
		firstAt: { required: true, type: Date },
		lastAt: { required: true, type: Date },
		/** Map the last completion was on (any version of the mission's map). */
		map: { default: "", type: String },
		mission: { required: true, type: String },
		/** Carried over to the player's normal challenges. */
		movedAt: { type: Date },
		pack: { required: true, type: String },
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "game_mvm_challenges", timestamps: true }
);
gameMvmChallengeSchema.index(
	{ challenge: 1, mission: 1, pack: 1, steamId: 1 },
	{ unique: true }
);
gameMvmChallengeSchema.index({ steamId: 1, pack: 1 });

export const GameMvmChallengeModel = defineModel(
	"GameMvmChallenge",
	gameMvmChallengeSchema
);
export type GameMvmChallenge = InferSchemaType<typeof gameMvmChallengeSchema>;
