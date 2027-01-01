// Work package: social. Drafts (#240): the posts, forum threads and comments a
// player wrote and did not post yet, saved to their account. Only the writer reads them. Posting
// or deleting one removes the row, and so does deleting the account.
import { REPLY_AUDIENCES } from "@hype/contracts/social";
import { DRAFT_KINDS, POST_AUDIENCES } from "@hype/contracts/social-limits";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** What a forum thread has besides its text. */
const threadPartSchema = new Schema(
	{
		locked: { default: false, type: Boolean },
		pinned: { default: false, type: Boolean },
		poll: {
			default: null,
			type: new Schema(
				{
					length: { default: 0, type: Number },
					options: { default: [], type: [String] },
					question: { default: "", type: String },
				},
				{ _id: false }
			),
		},
		tagIds: { default: [], type: [String] },
		title: { default: "", type: String },
	},
	{ _id: false }
);

const postDraftSchema = new Schema(
	{
		/** A UUID made by the browser, so a repeated save is the same draft. */
		_id: { required: true, type: String },
		/** Others may react to it. Left out: the default of its kind. */
		allowReactions: { type: Boolean },
		/** Replies wait for the writer's approval. */
		approveReplies: { default: false, type: Boolean },
		/** Everyone, the writer's guild, or both. */
		audience: { default: "public", enum: POST_AUDIENCES, type: String },
		/** The box it comes back to by itself; null: it waits in the list. */
		box: { default: null, type: String },
		/** The link whose preview the writer closed. */
		cardOff: { default: null, type: String },
		/** Whose guestbook it is for; null: an ordinary post. */
		guestbookOfId: { default: null, ref: "User", type: ObjectId },
		/** What it becomes. A row without it is a post. */
		kind: { default: "post", enum: DRAFT_KINDS, type: String },
		/** Addresses of the attached pictures. */
		pictures: { default: [], type: [String] },
		replyAudience: { default: "anyone", enum: REPLY_AUDIENCES, type: String },
		/** The comment a reply answers. */
		replyTo: { default: null, type: String },
		text: { default: "", type: String },
		thread: { default: null, type: threadPartSchema },
		updatedAt: { default: Date.now, type: Date },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "social_post_drafts", versionKey: false }
);
// A writer's drafts, last saved first.
postDraftSchema.index({ userId: 1, updatedAt: -1, _id: -1 });

export const PostDraftModel = defineModel("PostDraft", postDraftSchema);
export type PostDraftRow = InferSchemaType<typeof postDraftSchema>;
