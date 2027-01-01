// Work package: social (new, no legacy tables)
//
// Reactions on activity posts and their comments (#6345), with the site's
// emotes or standard emoji. Hearts stay PostLike (./social.ts).
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* PostReaction: one emote or emoji of one player on one post or comment.     */
/* -------------------------------------------------------------------------- */
const postReactionSchema = new Schema(
	{
		createdAt: { default: Date.now, type: Date },
		/** A standard emoji; `emoteId` is then made from it. */
		emoji: { type: String },
		emoteId: { ref: "Emote", required: true, type: ObjectId },
		/** The post or comment: both are rows of `social_posts`. */
		postId: { ref: "Post", required: true, type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "social_post_reactions", versionKey: false }
);
// Each reaction once per player and post; also serves a page of posts.
postReactionSchema.index(
	{ postId: 1, emoteId: 1, userId: 1 },
	{ unique: true }
);

export const PostReactionModel = defineModel(
	"PostReaction",
	postReactionSchema
);
export type PostReaction = InferSchemaType<typeof postReactionSchema>;
