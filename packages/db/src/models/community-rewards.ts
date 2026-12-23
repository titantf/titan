// CommunityReward: what a player is owed when a community challenge week ends,
// by place (#1406).
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

export const COMMUNITY_REWARD_STATUSES = [
	"pending",
	"paid",
	"skipped",
] as const;
export const COMMUNITY_REWARD_SKIPS = [
	"banned",
	"deleted",
	"excluded",
] as const;

const communityRewardChestSchema = new Schema(
	{
		count: { min: 1, required: true, type: Number },
		tier: { required: true, type: String },
	},
	{ _id: false }
);

const communityRewardSchema = new Schema(
	{
		/** Still owed at the end: without the chest paid when the goal was met. */
		chests: { default: [], type: [communityRewardChestSchema] },
		gems: { default: 0, min: 0, type: Number },
		paidAt: { default: null, type: Date },
		points: { default: 0, min: 0, type: Number },
		/** Final place; tied players share it. */
		rank: { min: 1, required: true, type: Number },
		skip: { enum: COMMUNITY_REWARD_SKIPS, type: String },
		status: { enum: COMMUNITY_REWARD_STATUSES, required: true, type: String },
		steamId: { required: true, type: String },
		/** Missing for a helper without an account ("deleted"). */
		userId: { ref: "User", type: ObjectId },
		weekId: {
			ref: "CommunityChallengeWeek",
			required: true,
			type: ObjectId,
		},
	},
	{ collection: "community_rewards", timestamps: true }
);
communityRewardSchema.index({ weekId: 1, steamId: 1 }, { unique: true });
communityRewardSchema.index({ weekId: 1, status: 1, rank: 1 });

export const CommunityRewardModel = defineModel(
	"CommunityReward",
	communityRewardSchema
);
export type CommunityRewardDoc = InferSchemaType<typeof communityRewardSchema>;
