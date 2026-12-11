// Reports on posts and comments, and the moderators' decisions on them.

import { z } from "zod";

import { objectIdSchema } from "../tf2-shared/ids";
import { plainTextSchema } from "../tf2-shared/plain-text";
import { POST_KINDS } from "./posts";
import { pageResultSchema, pageShape, searchParamsSchema } from "./query";

/** What can be reported: either kind of post, or a comment under one. */
export const REPORT_TARGET_KINDS = [...POST_KINDS, "comment"] as const;
export const reportTargetKindSchema = z.enum(REPORT_TARGET_KINDS);
export type ReportTargetKind = z.infer<typeof reportTargetKindSchema>;

export const REPORT_REASONS = [
	"scam",
	"real-money",
	"offensive",
	"spam",
	"wrong-item",
	"other",
] as const;
export const MAX_REPORT_DETAILS = 500;

/**
 * A report's details are a reporter's own words about the target ("asked
 * for PayPal"), so they are plain text but not held to the offer rule.
 */
export const reportInputSchema = z.strictObject({
	details: plainTextSchema(MAX_REPORT_DETAILS).optional(),
	reason: z.enum(REPORT_REASONS),
});
export type ReportInput = z.infer<typeof reportInputSchema>;

/** open until a moderator decides: hidden, kept, or (comments) deleted. */
export const REPORT_STATES = ["open", "hidden", "kept", "deleted"] as const;
export type ReportState = (typeof REPORT_STATES)[number];

export const reportSchema = z.object({
	createdAt: z.iso.datetime(),
	details: z.string(),
	id: objectIdSchema,
	reason: z.enum(REPORT_REASONS),
	reporterId: objectIdSchema,
	state: z.enum(REPORT_STATES),
	targetId: objectIdSchema,
	targetKind: reportTargetKindSchema,
	/** The post a reported comment sits under; the post itself for a post. */
	postId: objectIdSchema,
});
export type Report = z.infer<typeof reportSchema>;

export const reportPageSchema = pageResultSchema(reportSchema);
export type ReportPage = z.infer<typeof reportPageSchema>;

/** The moderation queue's filters; open reports by default, newest first. */
export const reportQuerySchema = searchParamsSchema({
	...pageShape,
	state: z.enum(REPORT_STATES).optional(),
	targetKind: reportTargetKindSchema.optional(),
});
export type ReportQuery = z.infer<typeof reportQuerySchema>;

export const MAX_MODERATION_REASON = 300;

/** A moderator hides or restores a post or a comment; open reports on it are resolved. */
export const visibilityInputSchema = z.strictObject({
	hidden: z.boolean(),
	reason: plainTextSchema(MAX_MODERATION_REASON).optional(),
});
export type VisibilityInput = z.infer<typeof visibilityInputSchema>;

export const visibilityResultSchema = z.object({
	hidden: z.boolean(),
	hiddenReason: z.string().nullable(),
	id: objectIdSchema,
	/** Open reports on the target that this decision resolved. */
	resolvedReports: z.number().int(),
});
export type VisibilityResult = z.infer<typeof visibilityResultSchema>;

/** A moderator deletes a comment for good; the reason is kept on the comment. */
export const moderatorDeleteInputSchema = z.strictObject({
	reason: plainTextSchema(MAX_MODERATION_REASON, { min: 1 }),
});
export type ModeratorDeleteInput = z.infer<typeof moderatorDeleteInputSchema>;

export const deleteResultSchema = z.object({
	id: objectIdSchema,
	/** Open reports on the comment that this deletion resolved. */
	resolvedReports: z.number().int(),
});
export type DeleteResult = z.infer<typeof deleteResultSchema>;
