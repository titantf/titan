// Zod shapes of the community writer routes (#232) and the text fields every
// blog post has, which the staff editor's route (`/api/social/blog`) shares.
// Paths, limits and error codes are in ./blog-drafts.
import { z } from "zod";

import {
	BLOG_CONTENT_MAX,
	BLOG_DRAFT_STAFF_STATUSES,
	BLOG_DRAFT_STATUSES,
	BLOG_PATCH_NUMBER_MAX,
	BLOG_TITLE_MAX,
} from "./blog-drafts";

const HTTP_URL_RE = /^https?:\/\//i;
const PATCH_NUMBER_RE = /^[\w.-]+$/;

const iso = z.string().describe("ISO 8601 time (UTC)");

/** The number of a patch note, as in `/updates/patches/:number`. */
export const patchNumberSchema = z
	.string()
	.trim()
	.min(1, "Patch number is required")
	.max(BLOG_PATCH_NUMBER_MAX)
	.regex(PATCH_NUMBER_RE, "Letters, digits, dots and dashes only");

/** Title, text and banner of a blog post, from staff or from a writer. */
export const blogTextShape = {
	banner: z
		.string()
		.trim()
		.max(2048)
		.refine((v) => v === "" || HTTP_URL_RE.test(v), "Must be an http(s) URL")
		.default(""),
	content: z
		.string()
		.trim()
		.min(1, "Content is required")
		.max(BLOG_CONTENT_MAX),
	title: z.string().trim().min(1, "Title is required").max(BLOG_TITLE_MAX),
};

/**
 * POST body of a writer's draft. Strict: `visible` and `pinned` are
 * for staff, and sending them is refused rather than ignored.
 */
export const blogDraftBodySchema = z.strictObject({
	...blogTextShape,
	/** Linked patch number, empty for none. */
	patchNumber: patchNumberSchema.or(z.literal("")).default(""),
});
export type BlogDraftBody = z.input<typeof blogDraftBodySchema>;
export type BlogDraftInput = z.output<typeof blogDraftBodySchema>;

/**
 * PATCH body. `updatedAt` is that of the version the change was made on: text
 * that was saved in another tab since then is not written over.
 */
export const blogDraftPatchBodySchema = blogDraftBodySchema.extend({
	updatedAt: z.iso.datetime().optional(),
});
export type BlogDraftPatch = z.output<typeof blogDraftPatchBodySchema>;

/** POST /:id/submit body: the version the writer read before they sent it. */
export const blogDraftSubmitBodySchema = z.object({
	updatedAt: z.iso.datetime().optional(),
});

/** One row of the writer's own list. */
export const blogDraftRowSchema = z.object({
	/** The post on the blog; null before that, or once staff took it down. */
	blogPostId: z.string().nullable(),
	createdAt: iso,
	decidedAt: iso.nullable(),
	id: z.string(),
	/** What staff wrote when they turned it down. */
	rejectReason: z.string().nullable(),
	status: z.enum(BLOG_DRAFT_STATUSES),
	submittedAt: iso.nullable(),
	title: z.string(),
	updatedAt: iso,
});
export type BlogDraftRow = z.infer<typeof blogDraftRowSchema>;

/** One of the writer's own drafts, with its text. */
export const blogDraftSchema = blogDraftRowSchema.extend({
	banner: z.string(),
	content: z.string(),
	patchNumber: z.string(),
});
export type BlogDraft = z.infer<typeof blogDraftSchema>;

/** GET /: last changed first. */
export const blogDraftListSchema = z.object({
	items: z.array(blogDraftRowSchema),
	/** False: they can read what they wrote, but not write or send any. */
	writer: z.boolean(),
});
export type BlogDraftList = z.infer<typeof blogDraftListSchema>;

export const blogDraftResponseSchema = z.object({
	draft: blogDraftSchema,
	writer: z.boolean(),
});
export type BlogDraftResponse = z.infer<typeof blogDraftResponseSchema>;

export const blogDraftDeletedSchema = z.object({ deleted: z.literal(true) });

const personSchema = z.object({
	avatar: z.string(),
	id: z.string(),
	name: z.string(),
	steamId: z.string(),
});
export type BlogDraftPerson = z.infer<typeof personSchema>;

/** One row of the staff lists. */
export const staffBlogDraftRowSchema = z.object({
	author: personSchema,
	blogPostId: z.string().nullable(),
	decidedAt: iso.nullable(),
	decidedBy: personSchema.nullable(),
	id: z.string(),
	rejectReason: z.string().nullable(),
	status: z.enum(BLOG_DRAFT_STAFF_STATUSES),
	submittedAt: iso,
	title: z.string(),
});
export type StaffBlogDraftRow = z.infer<typeof staffBlogDraftRowSchema>;

export const staffBlogDraftPageSchema = z.object({
	items: z.array(staffBlogDraftRowSchema),
	nextCursor: z.string().nullable(),
});
export type StaffBlogDraftPage = z.infer<typeof staffBlogDraftPageSchema>;

/** One post waiting for a decision, as it will look on the blog. */
export const staffBlogDraftSchema = staffBlogDraftRowSchema.extend({
	banner: z.string(),
	html: z.string(),
	patchNumber: z.string(),
});
export type StaffBlogDraft = z.infer<typeof staffBlogDraftSchema>;

/**
 * The `submittedAt` of the version the staff member read. A post that was
 * taken back and sent again since then is not decided by mistake.
 */
const submittedAt = z.iso.datetime();

export const blogDraftPublishBodySchema = z.object({ submittedAt });
export const blogDraftRejectBodySchema = z.object({
	/** The writer reads it. */
	reason: z.string().trim().min(3).max(500),
	submittedAt,
});

export const blogDraftPublishedSchema = z.object({ blogPostId: z.string() });
export type BlogDraftPublished = z.infer<typeof blogDraftPublishedSchema>;
export const blogDraftRejectedSchema = z.object({ rejected: z.literal(true) });

export const blogWriterSchema = z.object({
	createdAt: iso,
	grantedBy: personSchema.nullable(),
	user: personSchema,
});
export type BlogWriter = z.infer<typeof blogWriterSchema>;

export const blogWriterListSchema = z.object({
	items: z.array(blogWriterSchema),
});
export type BlogWriterList = z.infer<typeof blogWriterListSchema>;

/** PUT and DELETE /:userId: whether the player has the role now. */
export const blogWriterResultSchema = z.object({ writer: z.boolean() });
