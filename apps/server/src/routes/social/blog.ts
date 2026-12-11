// Blog + patch notes endpoints (blog.php, patch.php).
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { objectId, rateLimit, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	createBlog,
	getBlog,
	listBlogs,
	recordBlogView,
	updateBlog,
} from "../../services/social/blog";
import {
	createPatch,
	getPatch,
	listPatches,
	recordPatchView,
	updatePatch,
} from "../../services/social/patches";
import { actorOf, isEditor, trackedViewerOf } from "./context";

const LEGACY_ID_RE = /^\d{1,9}$/u;
const HTTP_URL_RE = /^https?:\/\//iu;

const httpUrl = z
	.string()
	.trim()
	.max(2048)
	.refine((v) => v === "" || HTTP_URL_RE.test(v), "Must be an http(s) URL");

const PATCH_NUMBER_RE = /^[\w.-]+$/u;
const patchNumber = z
	.string()
	.trim()
	.min(1, "Patch number is required")
	.max(32)
	.regex(PATCH_NUMBER_RE, "Letters, digits, dots and dashes only");

const blogBody = z.object({
	banner: httpUrl.default(""),
	content: z.string().trim().min(1, "Content is required").max(100_000),
	patchNumber: patchNumber.nullish().or(z.literal("")),
	pinned: z.boolean().default(false),
	title: z.string().trim().min(1, "Title is required").max(200),
	visible: z.boolean().default(false),
});

const patchBody = z.object({
	banner: httpUrl.default(""),
	blogId: objectId.nullish().or(z.literal("")),
	content: z.string().trim().min(1, "Content is required").max(100_000),
	number: patchNumber,
	pinned: z.boolean().default(false),
	title: z.string().trim().max(200).default(""),
	visible: z.boolean().default(false),
});

const blogIdParam = z.object({
	id: objectId.or(z.string().regex(LEGACY_ID_RE)),
});
const patchNumberParam = z.object({ number: patchNumber });
/** Unique views are counted by an explicit POST after mount, never by a GET. */
const viewLimit = () =>
	rateLimit({ key: "social.view", max: 60, store: "memory", windowMs: 60_000 });
const viewResponse = z.object({ viewCount: z.number().int() });
/** `q`: words to find (all of them, any order); the service reads the first 64 characters. */
const listQuery = z.object({ q: z.string().max(500).default("") });

export const blogRoutes = new Hono<AppEnv>()
	/** GET /blog?q= → { published, drafts (editors), canEdit }. */
	.get("/blog", validate("query", listQuery), async (c) => {
		const editor = isEditor(c);
		const { q } = c.req.valid("query");
		return c.json({ ...(await listBlogs(editor, q)), canEdit: editor });
	})
	/** GET /blog/:id → detail (pure read; views are counted by POST /blog/:id/view). */
	.get("/blog/:id", validate("param", blogIdParam), async (c) => {
		const editor = isEditor(c);
		const blog = await getBlog(
			c.req.valid("param").id,
			trackedViewerOf(c),
			editor
		);
		return c.json({ blog, canEdit: editor });
	})
	/** POST /blog/:id/view → { viewCount }; counts one unique view per signed-in reader. */
	.post(
		"/blog/:id/view",
		describe({ response: viewResponse, summary: "Count a blog view" }),
		viewLimit(),
		validate("param", blogIdParam),
		async (c) =>
			c.json({
				viewCount: await recordBlogView(
					c.req.valid("param").id,
					trackedViewerOf(c)
				),
			})
	)
	/** POST /blog (admin; legacy post_blog had no auth check). */
	.post(
		"/blog",
		describe({ status: 201 }),
		requireRole("admin"),
		idempotent(),
		validate("json", blogBody),
		async (c) => {
			const id = await createBlog(actorOf(c), c.req.valid("json"));
			return c.json({ id }, 201);
		}
	)
	/** PATCH /blog/:id (admin). */
	.patch(
		"/blog/:id",
		requireRole("admin"),
		idempotent(),
		validate("param", z.object({ id: objectId })),
		validate("json", blogBody),
		async (c) => {
			const { id } = c.req.valid("param");
			await updateBlog(id, c.req.valid("json"));
			return c.json({ id });
		}
	)
	/** GET /patches?q= → { published, drafts (editors), canEdit }. */
	.get("/patches", validate("query", listQuery), async (c) => {
		const editor = isEditor(c);
		const { q } = c.req.valid("query");
		return c.json({ ...(await listPatches(editor, q)), canEdit: editor });
	})
	/** GET /patches/:number → detail (prev/next, linked blog, likes, views; pure read). */
	.get("/patches/:number", validate("param", patchNumberParam), async (c) => {
		const editor = isEditor(c);
		const patch = await getPatch(
			c.req.valid("param").number,
			trackedViewerOf(c),
			editor
		);
		return c.json({ canEdit: editor, patch });
	})
	/** POST /patches/:number/view → { viewCount }. */
	.post(
		"/patches/:number/view",
		describe({ response: viewResponse, summary: "Count a patch view" }),
		viewLimit(),
		validate("param", patchNumberParam),
		async (c) =>
			c.json({
				viewCount: await recordPatchView(
					c.req.valid("param").number,
					trackedViewerOf(c)
				),
			})
	)
	/** POST /patches (admin; legacy post_patch had no auth check). */
	.post(
		"/patches",
		describe({ status: 201 }),
		requireRole("admin"),
		idempotent(),
		validate("json", patchBody),
		async (c) => {
			const number = await createPatch(actorOf(c), c.req.valid("json"));
			return c.json({ number }, 201);
		}
	)
	/** PATCH /patches/:number (admin). */
	.patch(
		"/patches/:number",
		requireRole("admin"),
		idempotent(),
		validate("param", patchNumberParam),
		validate("json", patchBody),
		async (c) => {
			const number = await updatePatch(
				c.req.valid("param").number,
				c.req.valid("json")
			);
			return c.json({ number });
		}
	);
