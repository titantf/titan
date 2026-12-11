// Work package: social. Player follows (one way, like X): following someone
// puts their posts in your Following feed, and their profile shows "Follows
// you" when they follow you back. Two follows in opposite directions make
// friends (Titan Farm friend watering). A follow keeps its first `createdAt`
// while it exists; unfollowing deletes it, so following again starts over.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const followSchema = new Schema(
	{
		createdAt: { default: Date.now, immutable: true, type: Date },
		followeeId: { required: true, type: Schema.Types.ObjectId },
		followerId: { required: true, type: Schema.Types.ObjectId },
	},
	{ collection: "social_follows", versionKey: false }
);
// Who I follow, newest first (Following list, Following feed, counts).
followSchema.index({ followerId: 1, createdAt: -1, _id: -1 });
followSchema.index({ followerId: 1, followeeId: 1 }, { unique: true });
// Who follows me, newest first (Followers list, counts, "Follows you").
followSchema.index({ followeeId: 1, createdAt: -1, _id: -1 });
followSchema.index({ followeeId: 1, followerId: 1 });

export const FollowModel = defineModel("Follow", followSchema);
export type Follow = InferSchemaType<typeof followSchema>;

/**
 * How far the owner follow has walked the players (`followOwnerOfNewPlayers`):
 * one row per owner SteamID64, the last profile `_id` already given the follow.
 * Only profiles after it are touched, so a player who unfollows the owner is
 * never made to follow again.
 */
const ownerFollowCursorSchema = new Schema(
	{
		_id: { required: true, type: String },
		lastProfileId: { required: true, type: Schema.Types.ObjectId },
		updatedAt: { default: Date.now, type: Date },
	},
	{ collection: "social_owner_follow_cursors", versionKey: false }
);

export const OwnerFollowCursorModel = defineModel(
	"OwnerFollowCursor",
	ownerFollowCursorSchema
);
