// Staff console: posts manager (/admin/posts). Mounted at /api/social/staff
// by ../social.ts. Every route needs mod or higher.
//
// GET   /content                       activity posts, feed comments or wall comments
// POST  /content/:kind/:id/remove      { reason } → removed for everyone (deleted = 2)
// POST  /content/:kind/:id/restore     { reason } → visible again (staff removals only)
// POST  /content/bulk                  one action on many of them, each checked and logged (#1214)
// PUT   /posts/:id/pin                 { pinned } → on top of the home feed, or not (#811)

import {
	CONTENT_BULK_ACTIONS,
	CONTENT_BULK_MAX,
	CONTENT_BULK_REASON_ACTIONS,
	type ContentBulkInput,
} from "@hype/contracts/content-bulk";
import { pinPostSchema } from "@hype/contracts/social";
import {
	STAFF_CONTENT_KINDS,
	STAFF_CONTENT_SORTS,
	STAFF_CONTENT_STATES,
} from "@hype/contracts/staff-content";
import { pageQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	objectId,
	rateLimit,
	requireRole,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { timezoneQuery } from "../../services/core/zone-days";
import { setHomePin } from "../../services/social/home-pins";
import {
	staffRemoveContent,
	staffRestoreContent,
} from "../../services/social/staff-actions";
import { bulkContent } from "../../services/social/staff-bulk";
import { listStaffContent } from "../../services/social/staff-content";
import { actorOf } from "../admin/shared";
import {
	contentPageSchema,
	contentRowSchema,
	REMOVE_ERRORS,
	RESTORE_ERRORS,
	reasonBody,
} from "../staff-content-schemas";

const TAGS = ["social"];

/** A date, `YYYY-MM-DD`; an empty value means no bound. */
const dayParam = z
	.union([z.iso.date(), z.literal("")])
	.optional()
	.transform((v) => v || undefined);

const listQuery = pageQuerySchema.extend({
	/** A user id or a SteamID in any format. */
	author: z.string().trim().max(64).optional(),
	/** Written on or after this day (in `timezone`). */
	from: dayParam,
	kind: z.enum(STAFF_CONTENT_KINDS).default("post"),
	limit: z.coerce.number().int().min(1).max(100).default(25),
	/** Text search (see `listStaffContent` for what each kind searches). */
	q: z.string().trim().max(100).optional(),
	/**
	 * `liked` needs likes (not `wall`), `comments` is for posts, `removed`
	 * (most recently removed first) for `state=removed`; else 400 INVALID_SORT.
	 */
	sort: z.enum(STAFF_CONTENT_SORTS).default("newest"),
	/** `removed` = deleted by the author or removed by staff. */
	state: z.enum(STAFF_CONTENT_STATES).default("visible"),
	/** Zone the From and To days are in; UTC without one. */
	timezone: timezoneQuery,
	/** Written on or before this day (in `timezone`). */
	to: dayParam,
});

const targetParam = z.object({
	id: objectId,
	kind: z.enum(STAFF_CONTENT_KINDS),
});

const postParam = z.object({ id: objectId });

const bulkBody = z
	.object({
		action: z.enum(CONTENT_BULK_ACTIONS).describe("pin and unpin: posts only"),
		filter: z
			.object({
				author: listQuery.shape.author,
				from: dayParam,
				q: listQuery.shape.q,
				state: z.enum(STAFF_CONTENT_STATES),
				timezone: timezoneQuery,
				to: dayParam,
			})
			.optional()
			.describe("Every row the staff list filter matches"),
		ids: z
			.array(objectId)
			.min(1)
			.max(CONTENT_BULK_MAX)
			.optional()
			.describe("Picked ids"),
		kind: z.enum(STAFF_CONTENT_KINDS),
		reason: z
			.string()
			.trim()
			.min(3)
			.max(500)
			.optional()
			.describe("remove and restore: saved in the staff log"),
	})
	.refine((b) => (b.ids === undefined) !== (b.filter === undefined), {
		message: "Send either ids or filter.",
	})
	.refine(
		(b) =>
			Boolean(b.reason) ||
			!(CONTENT_BULK_REASON_ACTIONS as readonly string[]).includes(b.action),
		{ message: "Give a reason for the staff log.", path: ["reason"] }
	)
	.refine(
		(b) => b.kind === "post" || b.action === "remove" || b.action === "restore",
		{ message: "Only posts can be pinned.", path: ["action"] }
	);

const bulkResultSchema = z.object({
	changed: z.array(z.string()),
	skipped: z.array(z.object({ id: z.string(), why: z.string() })),
});

const PIN_ERRORS = [
	{ code: "NOT_FOUND", status: 404 },
	{ code: "GUILD_ONLY", status: 409 },
	{ code: "PIN_LIMIT", status: 409 },
];

/** Caps how much one staff account can remove, restore or pin in a minute. */
const actionLimit = () =>
	rateLimit({ key: "social.staff.content", max: 120, windowMs: 60_000 });

export const socialStaffRoutes = new Hono<AppEnv>()
	.use(requireRole("mod"))
	.get(
		"/content",
		describe({
			errors: [
				{ code: "INVALID_SORT", status: 400 },
				{ code: "INVALID_RANGE", status: 400 },
			],
			response: contentPageSchema,
			summary:
				"Posts, feed comments or profile wall comments of all players (mod)",
			tags: TAGS,
		}),
		validate("query", listQuery),
		async (c) => {
			const { author, q, ...rest } = c.req.valid("query");
			return c.json(
				await listStaffContent(
					{ ...rest, author: author || undefined, q: q || undefined },
					actorOf(c)
				)
			);
		}
	)
	.post(
		"/content/bulk",
		describe({
			errors: [{ code: "BULK_SIZE", status: 400 }],
			response: bulkResultSchema,
			summary:
				"One staff action on many posts or comments (each checked and logged) (mod)",
			tags: TAGS,
		}),
		rateLimit({ key: "social.staff.bulk", max: 20, windowMs: 60_000 }),
		idempotent(),
		validate("json", bulkBody),
		async (c) =>
			c.json(
				await bulkContent(actorOf(c), c.req.valid("json") as ContentBulkInput)
			)
	)
	.post(
		"/content/:kind/:id/remove",
		describe({
			errors: REMOVE_ERRORS,
			response: contentRowSchema,
			summary: "Remove a post or comment for everyone, with a reason (mod)",
			tags: TAGS,
		}),
		actionLimit(),
		idempotent(),
		validate("param", targetParam),
		validate("json", reasonBody),
		async (c) => {
			const { id, kind } = c.req.valid("param");
			return c.json(
				await staffRemoveContent(
					actorOf(c),
					kind,
					id,
					c.req.valid("json").reason
				)
			);
		}
	)
	.post(
		"/content/:kind/:id/restore",
		describe({
			errors: RESTORE_ERRORS,
			response: contentRowSchema,
			summary: "Restore a post or comment that staff removed (mod)",
			tags: TAGS,
		}),
		actionLimit(),
		idempotent(),
		validate("param", targetParam),
		validate("json", reasonBody),
		async (c) => {
			const { id, kind } = c.req.valid("param");
			return c.json(
				await staffRestoreContent(
					actorOf(c),
					kind,
					id,
					c.req.valid("json").reason
				)
			);
		}
	)
	.put(
		"/posts/:id/pin",
		describe({
			errors: PIN_ERRORS,
			response: pinPostSchema,
			summary:
				"Pin an activity post to the top of the home feed, or unpin it (mod)",
			tags: TAGS,
		}),
		actionLimit(),
		idempotent(),
		validate("param", postParam),
		validate("json", pinPostSchema),
		async (c) =>
			c.json(
				await setHomePin(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").pinned
				)
			)
	);
