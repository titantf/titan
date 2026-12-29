// Telling players about new posts of the players whose bell they turned on
// (#5094): one row per post, written in the transaction that makes the post
// and worked off by the `post-bells` job (apps/server
// services/social/post-bells). The row is deleted once everybody was told.
import { type InferSchemaType, Schema, type Types } from "mongoose";

import { defineModel } from "../lib/model";

const postNoticeSchema = new Schema(
	{
		createdAt: { default: Date.now, immutable: true, type: Date },
		/** The last follower of the pages told so far; null = none yet. */
		cursor: { default: null, type: Schema.Types.ObjectId },
		postId: { required: true, type: Schema.Types.ObjectId },
	},
	{ collection: "social_post_notices", versionKey: false }
);
postNoticeSchema.index({ postId: 1 }, { unique: true });

export const PostNoticeModel = defineModel("PostNotice", postNoticeSchema);
export type PostNotice = InferSchemaType<typeof postNoticeSchema>;

/** One row, as `.lean<PostNoticeRow[]>()` reads it. */
export interface PostNoticeRow {
	_id: Types.ObjectId;
	createdAt: Date;
	cursor: Types.ObjectId | null;
	postId: Types.ObjectId;
}
