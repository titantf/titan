// Work package: social. Player follows (one way, like X): following someone
// puts their posts in your Following feed, and their profile shows "Follows
// you" when they follow you back. Two follows in opposite directions make
// friends (#149). A follow keeps its first `createdAt` while it exists;
// unfollowing deletes it, so following again starts over.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const followSchema = new Schema(
	{
		createdAt: { default: Date.now, immutable: true, type: Date },
		followeeId: { required: true, type: Schema.Types.ObjectId },
		followerId: { required: true, type: Schema.Types.ObjectId },
		/** The follower asks for a follow back: an open friend request (#149). */
		friendAskedAt: { type: Date },
		/** The followed player declined that request; its sender is not told. */
		friendDeclinedAt: { type: Date },
		/** The follower hears about new posts since then (#5094); unset: off. */
		postBellAt: { type: Date },
		/** When the follower last heard about one, for the hourly limit. */
		postToldAt: { type: Date },
	},
	{ collection: "social_follows", versionKey: false }
);
// Who I follow, newest first (Following list, Following feed, counts).
followSchema.index({ followerId: 1, createdAt: -1, _id: -1 });
followSchema.index({ followerId: 1, followeeId: 1 }, { unique: true });
// Who follows me, newest first (Followers list, counts, "Follows you").
followSchema.index({ followeeId: 1, createdAt: -1, _id: -1 });
followSchema.index({ followeeId: 1, followerId: 1 });
// Open friend requests, received and sent, newest first. Few follows ask.
followSchema.index(
	{ followeeId: 1, friendAskedAt: -1, _id: -1 },
	{ partialFilterExpression: { friendAskedAt: { $exists: true } } }
);
followSchema.index(
	{ followerId: 1, friendAskedAt: -1, _id: -1 },
	{ partialFilterExpression: { friendAskedAt: { $exists: true } } }
);
// Who hears about a player's new posts, in the order the `post-bells` job
// pages them. Few follows have the bell on.
followSchema.index(
	{ followeeId: 1, followerId: 1, postBellAt: 1 },
	{ partialFilterExpression: { postBellAt: { $exists: true } } }
);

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
