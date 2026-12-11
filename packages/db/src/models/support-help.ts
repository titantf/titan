// Work package: support (help center)
//
// Legacy `help_category`, `help_article`, `help_feedback` (mapped in
// `supportLegacyTableMap` in ./support). Article numbers draw from
// `SupportCounter` (`nextSupportNumber` in ./support).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* Help center: legacy `help_category`, `help_article`, `help_feedback`.       */
/* -------------------------------------------------------------------------- */
const helpCategorySchema = new Schema(
	{
		...legacyField, // id
		description: { default: "", type: String }, // description
		name: { required: true, trim: true, type: String }, // name
		priority: { default: 0, type: Number }, // priority (ASC)
		slug: { trim: true, type: String }, // new: help center pack topic key (services/support/help/sync)
	},
	{ collection: "help_categories", timestamps: true }
);
helpCategorySchema.plugin(legacyPlugin);
helpCategorySchema.index({ priority: 1, _id: 1 });

export const HelpCategoryModel = defineModel(
	"HelpCategory",
	helpCategorySchema
);
export type HelpCategory = InferSchemaType<typeof helpCategorySchema>;

/** Legacy `help_article.pending`: 0 published, 1 pending review, 2 rejected/deleted. */
export const HELP_ARTICLE_STATUSES = [
	"published",
	"pending",
	"rejected",
] as const;
export type HelpArticleStatus = (typeof HELP_ARTICLE_STATUSES)[number];

const helpArticleSchema = new Schema(
	{
		...legacyField, // id
		authorId: { ref: "User", required: true, type: ObjectId }, // steamid → user
		categoryId: { default: null, ref: "HelpCategory", type: ObjectId }, // category (0 = general → null)
		content: { default: "", type: String }, // content (markdown, legacy escapes removed on import)
		editedAt: { default: Date.now, type: Date }, // date (created or last edited)
		featured: { default: false, type: Boolean }, // featured
		icon: { default: "", trim: true, type: String }, // icon (legacy CSS classes; display hint only)
		number: { required: true, type: Number }, // id (display / URL)
		status: {
			default: "pending",
			enum: HELP_ARTICLE_STATUSES,
			type: String,
		}, // pending
		slug: { trim: true, type: String }, // new: help center pack article key (services/support/help/sync)
		steamId: { type: String }, // steamid, denormalized
		title: { required: true, trim: true, type: String }, // title
		views: { default: 0, type: Number }, // views
	},
	{ collection: "help_articles", timestamps: true }
);
helpArticleSchema.plugin(legacyPlugin);
helpArticleSchema.index({ number: 1 }, { unique: true });
helpArticleSchema.index({ categoryId: 1, status: 1, editedAt: -1 });
helpArticleSchema.index({ authorId: 1, status: 1, editedAt: -1 });
helpArticleSchema.index({ featured: 1, status: 1, views: -1 });
helpArticleSchema.index({ status: 1, editedAt: -1 });

export const HelpArticleModel = defineModel("HelpArticle", helpArticleSchema);
export type HelpArticle = InferSchemaType<typeof helpArticleSchema>;

/** Legacy `help_feedback.response`: 0 bad/no, 1 good/yes, 2 fair/meh. */
export const HELP_FEEDBACK = { bad: 0, fair: 2, good: 1 } as const;

const helpFeedbackSchema = new Schema(
	{
		...legacyField, // id
		articleId: { ref: "HelpArticle", required: true, type: ObjectId }, // article
		response: { enum: [0, 1, 2], required: true, type: Number }, // response
		steamId: { type: String }, // steamid, denormalized
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → user
	},
	{ collection: "help_feedback", timestamps: true } // updatedAt ← date
);
helpFeedbackSchema.plugin(legacyPlugin);
helpFeedbackSchema.index({ articleId: 1, userId: 1 }, { unique: true });
helpFeedbackSchema.index({ articleId: 1, response: 1 });

export const HelpFeedbackModel = defineModel(
	"HelpFeedback",
	helpFeedbackSchema
);
export type HelpFeedback = InferSchemaType<typeof helpFeedbackSchema>;
