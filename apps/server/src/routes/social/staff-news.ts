// Staff console news manager: blog posts and patch notes. Mounted at
// /api/social/staff, so the paths are /api/social/staff/blog and
// /api/social/staff/patches. Mods and up read the lists; publishing and
// pinning need admin and up (the same role as the editors in ./blog.ts).
import { STAFF_POST_SORTS } from "@hype/contracts/staff-events-news";
import { pageQuerySchema, parsePage } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { objectId, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import {
	listStaffPosts,
	setBlogState,
	setPatchState,
} from "../../services/social/staff-news";

const PATCH_NUMBER_RE = /^[\w.-]+$/u;

const BLOG_SORTS = ["newest", "oldest", "title", "views"] as const;

const blogQuery = pageQuerySchema.extend({
	/** `1`: only pinned posts. */
	pinned: z.enum(["0", "1"]).optional(),
	/** Title search (patch notes: title or number); literal, case-insensitive. */
	q: z.string().trim().max(120).optional(),
	/** Newest published first when left out. */
	sort: z.enum(BLOG_SORTS).default("newest"),
	state: z.enum(["published", "draft", "all"]).default("all"),
});
/** Patch notes can also be listed by version, highest first. */
const patchQuery = blogQuery.extend({
	sort: z.enum(STAFF_POST_SORTS).default("newest"),
});

const LIST_DESCRIPTION =
	"`counts` follow the search `q` and the `pinned` filter. `sort`: `newest` and `oldest` by publish date, `title` A to Z without regard to case, `views` most viewed first; patch notes also `version`, highest first.";

/** Publish / unpublish and pin / unpin: nothing else, and at least one. */
const stateBody = z
	.strictObject({
		pinned: z.boolean().optional(),
		visible: z.boolean().optional(),
	})
	.refine((v) => v.pinned !== undefined || v.visible !== undefined, {
		message: "Send visible, pinned or both",
	});

const count = z.number().int();
const rowSchema = z.object({
	announced: z.boolean(),
	author: z.object({ id: z.string(), name: z.string() }).nullable(),
	href: z.string(),
	id: z.string(),
	number: z.string().optional(),
	pinned: z.boolean(),
	publishedAt: z.string().nullable(),
	publishedBefore: z.boolean(),
	state: z.enum(["published", "draft"]),
	title: z.string(),
	updatedAt: z.string().nullable(),
	viewCount: count,
});
const listResponse = z.object({
	counts: z.object({ all: count, draft: count, published: count }),
	items: z.array(rowSchema),
	limit: count,
	page: count,
	pages: count,
	total: count,
});
const stateResponse = z.object({
	firstPublish: z.boolean(),
	item: rowSchema,
});

const STATE_DESCRIPTION =
	"Changes only `visible` and `pinned`; the text is kept. Publishing a draft does what the full edit does on publish: the publish date becomes now, the activity feed post is created when there is none yet, and the Discord announcement goes out once. Unpublishing is how a post is taken down (there is no delete).";

export const staffNewsRoutes = new Hono<AppEnv>()
	/** GET /blog?state=published|draft|all&q=&page=&limit= → rows + counts. */
	.get(
		"/blog",
		describe({
			description: LIST_DESCRIPTION,
			response: listResponse,
			summary: "Blog posts for staff (published and drafts), with counts",
		}),
		requireRole("mod"),
		validate("query", blogQuery),
		async (c) => {
			const { pinned, q, sort, state, ...page } = c.req.valid("query");
			return c.json(
				await listStaffPosts(
					"blog",
					{ pinned: pinned === "1", q, sort, state },
					parsePage(page)
				)
			);
		}
	)
	/** PATCH /blog/:id/state { visible?, pinned? } → { item, firstPublish }. */
	.patch(
		"/blog/:id/state",
		describe({
			description: STATE_DESCRIPTION,
			response: stateResponse,
			summary: "Publish, unpublish, pin or unpin a blog post",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", z.object({ id: objectId })),
		validate("json", stateBody),
		async (c) =>
			c.json(
				await setBlogState(
					staffActorOf(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)
	/** GET /patches?state=published|draft|all&q=&page=&limit= → rows + counts. */
	.get(
		"/patches",
		describe({
			description: LIST_DESCRIPTION,
			response: listResponse,
			summary: "Patch notes for staff (published and drafts), with counts",
		}),
		requireRole("mod"),
		validate("query", patchQuery),
		async (c) => {
			const { pinned, q, sort, state, ...page } = c.req.valid("query");
			return c.json(
				await listStaffPosts(
					"patches",
					{ pinned: pinned === "1", q, sort, state },
					parsePage(page)
				)
			);
		}
	)
	/** PATCH /patches/:number/state { visible?, pinned? } → { item, firstPublish }. */
	.patch(
		"/patches/:number/state",
		describe({
			description: STATE_DESCRIPTION,
			response: stateResponse,
			summary: "Publish, unpublish, pin or unpin a patch note",
		}),
		requireRole("admin"),
		idempotent(),
		validate(
			"param",
			z.object({
				number: z.string().trim().min(1).max(32).regex(PATCH_NUMBER_RE),
			})
		),
		validate("json", stateBody),
		async (c) =>
			c.json(
				await setPatchState(
					staffActorOf(c),
					c.req.valid("param").number,
					c.req.valid("json")
				)
			)
	);
