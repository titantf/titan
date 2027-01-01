// Work package: forum (new, no legacy tables)
//
// Emote reactions on forum replies (#1235). A thread's own are ForumReaction
// (./forum.ts), which feeds the thread's counters and trending score.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* ForumCommentReaction: one emote of one player on one reply.                */
/* -------------------------------------------------------------------------- */
const forumCommentReactionSchema = new Schema(
	{
		commentId: { ref: "ForumComment", required: true, type: ObjectId },
		createdAt: { default: Date.now, type: Date },
		/** A standard emoji (#6344); `emoteId` is then made from it. */
		emoji: { type: String },
		emoteId: { ref: "Emote", required: true, type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "forum_comment_reactions", versionKey: false }
);
// Each emote once per player and reply; also serves a page of replies in one
// read without fetching a document.
forumCommentReactionSchema.index(
	{ commentId: 1, emoteId: 1, userId: 1 },
	{ unique: true }
);

export const ForumCommentReactionModel = defineModel(
	"ForumCommentReaction",
	forumCommentReactionSchema
);
export type ForumCommentReaction = InferSchemaType<
	typeof forumCommentReactionSchema
>;
