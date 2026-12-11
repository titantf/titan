// Response schemas (OpenAPI) shared by the staff content routers:
// /api/social/staff (./social/staff.ts) and /api/forum/staff (./forum/staff.ts).
// The wire types are in @hype/contracts/staff-content.
import { staffReasonSchema } from "@hype/contracts/admin";
import { STAFF_CONTENT_KINDS } from "@hype/contracts/staff-content";
import { z } from "zod";

export const count = z.number().int().min(0);

export const personSchema = z.object({ id: z.string(), name: z.string() });

export const authorSchema = personSchema.extend({
	avatar: z.string(),
	role: z.enum(["user", "mod", "admin", "root"]),
	steamId: z.string(),
});

/**
 * Who removed it, when and why (null while visible), and what the viewer
 * may do with the row.
 */
export const removalShape = {
	can: z.object({ remove: z.boolean(), restore: z.boolean() }),
	removalReason: z.string().nullable(),
	removedAt: z.string().nullable(),
	removedBy: personSchema.nullable(),
	state: z.enum(["visible", "removedByAuthor", "removedByStaff"]),
};

/** `{ items, page, limit, pages, total }` around a row schema. */
export const pageOf = <T extends z.ZodType>(row: T) =>
	z.object({
		items: z.array(row),
		limit: z.number().int(),
		page: z.number().int(),
		pages: z.number().int(),
		total: count,
	});

export const stateCounts = z.object({ removed: count, visible: count });

/** `{ reason }` of a remove or restore, stored in the staff log. */
export const reasonBody = staffReasonSchema;

/** Error answers every remove and restore route can give. */
export const REMOVE_ERRORS = [
	{ code: "CANNOT_MODIFY_SELF", status: 400 },
	{ code: "FORBIDDEN", status: 403 },
	{ code: "ALREADY_REMOVED", status: 409 },
];
export const RESTORE_ERRORS = [
	{ code: "CANNOT_MODIFY_SELF", status: 400 },
	{ code: "FORBIDDEN", status: 403 },
	{ code: "REMOVED_BY_AUTHOR", status: 409 },
	{ code: "NOT_REMOVED", status: 409 },
];

export const contentRowSchema = z.object({
	...removalShape,
	author: authorSchema.nullable(),
	commentCount: count,
	createdAt: z.string(),
	editedAt: z.string().nullable(),
	href: z.string(),
	id: z.string(),
	kind: z.enum(STAFF_CONTENT_KINDS),
	likeCount: count,
	message: z.string(),
	system: z.boolean(),
	target: personSchema.nullable(),
});

export const contentPageSchema = pageOf(contentRowSchema).extend({
	counts: stateCounts,
	filterAuthor: personSchema.nullable(),
	searchWindowDays: z.number().int().nullable(),
});

const categoryLite = z.object({
	color: z.string(),
	id: z.string(),
	name: z.string(),
});

export const threadRowSchema = z.object({
	...removalShape,
	author: authorSchema,
	categories: z.array(categoryLite),
	commentCount: count,
	createdAt: z.string(),
	href: z.string(),
	id: z.string(),
	lastActivityAt: z.string(),
	locked: z.boolean(),
	pinned: z.boolean(),
	title: z.string(),
	viewCount: count,
});

export const threadPageSchema = pageOf(threadRowSchema).extend({
	counts: z.object({
		all: count,
		locked: count,
		pinned: count,
		removed: count,
	}),
	filterAuthor: personSchema.nullable(),
});

export const threadDetailSchema = threadRowSchema.extend({
	editedAt: z.string().nullable(),
	hasPoll: z.boolean(),
	message: z.string(),
	reactionCount: count,
});

export const replyRowSchema = z.object({
	...removalShape,
	author: authorSchema,
	createdAt: z.string(),
	href: z.string(),
	id: z.string(),
	likeCount: count,
	message: z.string(),
	nested: z.boolean(),
	thread: z.object({ id: z.string(), title: z.string() }),
});

export const replyPageSchema = pageOf(replyRowSchema).extend({
	counts: stateCounts,
	filterAuthor: personSchema.nullable(),
	searchWindowDays: z.number().int().nullable(),
});

export const staffCategorySchema = categoryLite.extend({
	description: z.string(),
	icon: z.string(),
	legacyId: z.number().nullable(),
	priority: z.number(),
	threadCount: count,
});
