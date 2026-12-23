// Work package: social. Post insights (#790): who saw an activity post, who
// opened its author's profile from it, who followed the author from it and
// who copied its link (a share).
// One row per (post, kind, reader, UTC day), so a reader counts once a day.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

export const POST_INSIGHT_KINDS = [
	"view",
	"profile",
	"follow",
	"share",
] as const;
export type PostInsightKind = (typeof POST_INSIGHT_KINDS)[number];

const postInsightSchema = new Schema(
	{
		/** Whole hours between the post and this row: the x axis of "Views over time". */
		ageH: { min: 0, required: true, type: Number },
		/** The post's author, for "Your typical post". */
		authorId: { required: true, type: Schema.Types.ObjectId },
		createdAt: { default: Date.now, immutable: true, type: Date },
		/** UTC day of the row, "YYYY-MM-DD". */
		day: { required: true, type: String },
		/** The reader followed the author at the time (the Followers filter). */
		follower: { default: false, type: Boolean },
		kind: { enum: POST_INSIGHT_KINDS, required: true, type: String },
		postId: { required: true, type: Schema.Types.ObjectId },
		/** Where a view happened (PROFILE_VIEW_SOURCES, #924); unset before. */
		source: { type: String },
		/** Signed-in reader; left out for a signed-out one. */
		userId: { type: Schema.Types.ObjectId },
		/**
		 * The reader: the user id, or for a signed-out reader "a:" and a hash
		 * that changes every day (no address is kept).
		 */
		viewer: { required: true, type: String },
	},
	{ collection: "social_post_insights", versionKey: false }
);
postInsightSchema.index(
	{ postId: 1, kind: 1, viewer: 1, day: 1 },
	{ unique: true }
);
postInsightSchema.index({ postId: 1, kind: 1, ageH: 1 });
postInsightSchema.index({ userId: 1 }, { sparse: true });
/** An author's insights page (#924): views per day, and per post. */
postInsightSchema.index({ authorId: 1, kind: 1, day: 1, postId: 1 });
/** The nightly daily totals of all authors. */
postInsightSchema.index({ day: 1, kind: 1 });

export const PostInsightModel = defineModel("PostInsight", postInsightSchema);
export type PostInsight = InferSchemaType<typeof postInsightSchema>;
