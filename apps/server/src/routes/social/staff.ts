// Staff console: posts manager (/admin/posts). Mounted at /api/social/staff
// by ../social.ts. Every route needs mod or higher.
//
// GET   /content                       activity posts, feed comments or wall comments
// POST  /content/:kind/:id/remove      { reason } → removed for everyone (deleted = 2)
// POST  /content/:kind/:id/restore     { reason } → visible again (staff removals only)
import {
	STAFF_CONTENT_KINDS,
	STAFF_CONTENT_SORTS,
	STAFF_CONTENT_STATES,
} from "@hype/contracts/staff-content";
import { pageQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { objectId, rateLimit, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	staffRemoveContent,
	staffRestoreContent,
} from "../../services/social/staff-actions";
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

/** A UTC date, `YYYY-MM-DD`; an empty value means no bound. */
const utcDate = z
	.union([z.iso.date(), z.literal("")])
	.optional()
	.transform((v) => v || undefined);

const listQuery = pageQuerySchema.extend({
	/** A user id or a SteamID in any format. */
	author: z.string().trim().max(64).optional(),
	/** Written on or after this day (UTC). */
	from: utcDate,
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
	/** Written on or before this day (UTC). */
	to: utcDate,
});

const targetParam = z.object({
	id: objectId,
	kind: z.enum(STAFF_CONTENT_KINDS),
});

/** Caps how much one staff account can remove or restore in a minute. */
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
				"Activity posts, feed comments or profile wall comments of all players (mod)",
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
	);
