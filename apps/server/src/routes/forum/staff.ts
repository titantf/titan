// Staff console: forum manager (/admin/forum). Mounted at /api/forum/staff by
// ../forum.ts. Every route needs mod or higher; reordering categories needs admin.
//
// GET    /threads                    threads of all players (state, category, q, author, sort)
// GET    /threads/:id                one thread with its text, also when removed
// PATCH  /threads/:id                { pinned?, locked?, tagIds? }
// POST   /threads/:id/remove         { reason } → removed for everyone (deleted = 2)
// POST   /threads/:id/restore        { reason } → visible again (staff removals only)
// GET    /replies                    replies of all players (state, q, author, thread, sort)
// POST   /replies/:id/remove         { reason }
// POST   /replies/:id/restore        { reason }
// GET    /categories                 categories with their thread counts
// POST   /categories/reorder         admin: { ids } in the wanted order
import {
	STAFF_CONTENT_STATES,
	STAFF_REPLY_SORTS,
	STAFF_THREAD_SORTS,
	STAFF_THREAD_STATES,
} from "@hype/contracts/staff-content";
import { pageQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { objectId, rateLimit, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	listStaffCategories,
	REORDER_MAX,
	reorderCategories,
} from "../../services/forum/categories";
import {
	staffRemoveReply,
	staffRemoveThread,
	staffRestoreReply,
	staffRestoreThread,
	staffUpdateThread,
} from "../../services/forum/staff-actions";
import {
	getStaffThread,
	listStaffReplies,
	listStaffThreads,
} from "../../services/forum/staff-lists";
import { actorOf } from "../admin/shared";
import {
	REMOVE_ERRORS,
	RESTORE_ERRORS,
	reasonBody,
	replyPageSchema,
	replyRowSchema,
	staffCategorySchema,
	threadDetailSchema,
	threadPageSchema,
	threadRowSchema,
} from "../staff-content-schemas";

const TAGS = ["forum"];
const idParam = z.object({ id: objectId });

const pageQuery = pageQuerySchema.extend({
	/** A user id or a SteamID in any format. */
	author: z.string().trim().max(64).optional(),
	limit: z.coerce.number().int().min(1).max(100).default(25),
	q: z.string().trim().max(100).optional(),
});

const threadQuery = pageQuery.extend({
	category: objectId.optional(),
	/** Last activity first unless asked otherwise. */
	sort: z.enum(STAFF_THREAD_SORTS).default("activity"),
	/** `all` = not removed. */
	state: z.enum(STAFF_THREAD_STATES).default("all"),
});

const replyQuery = pageQuery.extend({
	sort: z.enum(STAFF_REPLY_SORTS).default("newest"),
	state: z.enum(STAFF_CONTENT_STATES).default("visible"),
	thread: objectId.optional(),
});

const threadPatch = z
	.object({
		locked: z.boolean().optional(),
		pinned: z.boolean().optional(),
		/** Replaces the thread's categories (the service allows FORUM_MAX_TAGS). */
		tagIds: z.array(objectId).max(10).optional(),
	})
	.refine(
		(v) =>
			v.locked !== undefined ||
			v.pinned !== undefined ||
			v.tagIds !== undefined,
		{ message: "Nothing to change" }
	);

/** Caps how much one staff account can change in a minute. */
const actionLimit = () =>
	rateLimit({ key: "forum.staff.content", max: 120, windowMs: 60_000 });

export const forumStaffRoutes = new Hono<AppEnv>()
	.use(requireRole("mod"))
	/* -------------------------------- threads ------------------------------- */
	.get(
		"/threads",
		describe({
			response: threadPageSchema,
			summary: "Forum threads of all players, removed ones too (mod)",
			tags: TAGS,
		}),
		validate("query", threadQuery),
		async (c) => {
			const { author, category, q, ...rest } = c.req.valid("query");
			return c.json(
				await listStaffThreads(
					{ ...rest, author: author || undefined, category, q: q || undefined },
					actorOf(c)
				)
			);
		}
	)
	.get(
		"/threads/:id",
		describe({
			errors: [{ code: "THREAD_NOT_FOUND", status: 404 }],
			response: threadDetailSchema,
			summary: "One thread with its text, also when it is removed (mod)",
			tags: TAGS,
		}),
		validate("param", idParam),
		async (c) =>
			c.json(await getStaffThread(c.req.valid("param").id, actorOf(c)))
	)
	.patch(
		"/threads/:id",
		describe({
			errors: [
				{ code: "TOO_MANY_TAGS", status: 400 },
				{ code: "INVALID_TAG", status: 400 },
				{ code: "THREAD_REMOVED", status: 409 },
			],
			response: threadRowSchema,
			summary: "Pin, lock or re-categorise a thread (mod)",
			tags: TAGS,
		}),
		actionLimit(),
		idempotent(),
		validate("param", idParam),
		validate("json", threadPatch),
		async (c) =>
			c.json(
				await staffUpdateThread(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)
	.post(
		"/threads/:id/remove",
		describe({
			errors: REMOVE_ERRORS,
			response: threadRowSchema,
			summary: "Remove a thread for everyone, with a reason (mod)",
			tags: TAGS,
		}),
		actionLimit(),
		idempotent(),
		validate("param", idParam),
		validate("json", reasonBody),
		async (c) =>
			c.json(
				await staffRemoveThread(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").reason
				)
			)
	)
	.post(
		"/threads/:id/restore",
		describe({
			errors: RESTORE_ERRORS,
			response: threadRowSchema,
			summary: "Restore a thread that staff removed (mod)",
			tags: TAGS,
		}),
		actionLimit(),
		idempotent(),
		validate("param", idParam),
		validate("json", reasonBody),
		async (c) =>
			c.json(
				await staffRestoreThread(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").reason
				)
			)
	)
	/* -------------------------------- replies ------------------------------- */
	.get(
		"/replies",
		describe({
			response: replyPageSchema,
			summary: "Forum replies of all players, removed ones too (mod)",
			tags: TAGS,
		}),
		validate("query", replyQuery),
		async (c) => {
			const { author, q, ...rest } = c.req.valid("query");
			return c.json(
				await listStaffReplies(
					{ ...rest, author: author || undefined, q: q || undefined },
					actorOf(c)
				)
			);
		}
	)
	.post(
		"/replies/:id/remove",
		describe({
			errors: REMOVE_ERRORS,
			response: replyRowSchema,
			summary: "Remove a reply for everyone, with a reason (mod)",
			tags: TAGS,
		}),
		actionLimit(),
		idempotent(),
		validate("param", idParam),
		validate("json", reasonBody),
		async (c) =>
			c.json(
				await staffRemoveReply(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").reason
				)
			)
	)
	.post(
		"/replies/:id/restore",
		describe({
			errors: RESTORE_ERRORS,
			response: replyRowSchema,
			summary: "Restore a reply that staff removed (mod)",
			tags: TAGS,
		}),
		actionLimit(),
		idempotent(),
		validate("param", idParam),
		validate("json", reasonBody),
		async (c) =>
			c.json(
				await staffRestoreReply(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").reason
				)
			)
	)
	/* ------------------------------ categories ------------------------------ */
	.get(
		"/categories",
		describe({
			response: z.object({ items: z.array(staffCategorySchema) }),
			summary: "Forum categories with their thread counts (mod)",
			tags: TAGS,
		}),
		async (c) => c.json({ items: await listStaffCategories() })
	)
	.post(
		"/categories/reorder",
		describe({
			errors: [
				{ code: "INVALID_ORDER", status: 400 },
				{ code: "CATEGORY_LIST_CHANGED", status: 409 },
			],
			response: z.object({ ids: z.array(z.string()) }),
			summary: "Save the display order of the forum categories (admin)",
			tags: TAGS,
		}),
		requireRole("admin"),
		idempotent(),
		validate(
			"json",
			z.object({ ids: z.array(objectId).min(1).max(REORDER_MAX) })
		),
		async (c) =>
			c.json(await reorderCategories(c.req.valid("json").ids, actorOf(c)))
	);
