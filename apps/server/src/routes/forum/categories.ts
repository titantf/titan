// Forum categories (tags). Mounted at /api/forum/categories by ../forum.ts.
// Reads are public; create, edit and delete need admin and are written to
// the staff log with the category and what changed. The staff console also
// reads GET /api/forum/staff/categories and saves the order there (./staff.ts).
// A signed-in player watches a category to hear about its new threads (#1232).
//
// Legacy → API: forum.php categories → GET /, GET /:id (+ admin CRUD).
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	currentUser,
	rateLimit,
	requireAccess,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import {
	categoryStats,
	createCategory,
	deleteCategory,
	updateCategory,
} from "../../services/forum/categories";
import {
	setCategoryWatch,
	watchedCategories,
} from "../../services/forum/category-watch";
import { listCategories } from "../../services/forum/shared";
import { idParam, text } from "./shared";

export const categorySchema = z.object({
	/** Empty: no colour. */
	color: z
		.string()
		.regex(/^(?:[0-9a-f]{3,8})?$/i, "Hex colour without #")
		.optional(),
	description: text(1000).optional(),
	icon: text(100).optional(),
	name: text(60).refine(Boolean, { message: "Name required" }),
	priority: z.number().int().min(-10_000).max(10_000).optional(),
});

export const forumCategoryRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({ summary: "List forum tags (categories)", tags: ["forum"] }),
		async (c) => {
			cacheFor(c, 30);
			return c.json({ items: await listCategories() });
		}
	)
	// Before /:id, which would take "watching" for an id.
	.get(
		"/watching",
		describe({
			response: z.object({ ids: z.array(z.string()) }),
			summary: "The categories the viewer watches",
			tags: ["forum"],
		}),
		requireUser,
		async (c) => c.json(await watchedCategories(currentUser(c)))
	)
	.get("/:id", validate("param", idParam), async (c) => {
		const category = await categoryStats(c.req.valid("param").id);
		cacheFor(c, 60);
		return c.json(category);
	})
	.put(
		"/:id/watch",
		describe({
			errors: [{ code: "CATEGORY_NOT_FOUND", status: 404 }],
			response: z.object({ watching: z.boolean() }),
			summary: "Watch a category (its new threads notify the viewer), or stop",
			tags: ["forum"],
		}),
		requireUser,
		rateLimit({ key: "forum.category.watch", max: 30, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("param", idParam),
		validate("json", z.object({ watching: z.boolean() })),
		async (c) =>
			c.json(
				await setCategoryWatch(
					currentUser(c),
					c.req.valid("param").id,
					c.req.valid("json").watching
				)
			)
	)
	.post(
		"/",
		describe({
			errors: [{ code: "CATEGORY_NAME_TAKEN", status: 409 }],
			status: 201,
		}),
		requireAccess("forumTags"),
		idempotent(),
		validate("json", categorySchema),
		async (c) =>
			c.json(await createCategory(c.req.valid("json"), staffActorOf(c)), 201)
	)
	.patch(
		"/:id",
		describe({
			errors: [
				{ code: "CATEGORY_NOT_FOUND", status: 404 },
				{ code: "CATEGORY_NAME_TAKEN", status: 409 },
			],
		}),
		requireAccess("forumTags"),
		idempotent(),
		validate("param", idParam),
		validate("json", categorySchema.partial()),
		async (c) =>
			c.json(
				await updateCategory(
					c.req.valid("param").id,
					c.req.valid("json"),
					staffActorOf(c)
				)
			)
	)
	.delete(
		"/:id",
		requireAccess("forumTags"),
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(await deleteCategory(c.req.valid("param").id, staffActorOf(c)))
	);
