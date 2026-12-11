// Forum categories (tags). Mounted at /api/forum/categories by ../forum.ts.
// Reads are public; create, edit and delete need admin and are written to
// the staff log with the category and what changed. The staff console also
// reads GET /api/forum/staff/categories and saves the order there (./staff.ts).
//
// Legacy → API: forum.php categories → GET /, GET /:id (+ admin CRUD).
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { cacheFor, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import {
	createCategory,
	deleteCategory,
	updateCategory,
} from "../../services/forum/categories";
import {
	findCategory,
	listCategories,
	toCategoryDto,
} from "../../services/forum/shared";
import { idParam, text } from "./shared";

export const categorySchema = z.object({
	color: z
		.string()
		.regex(/^[0-9a-f]{3,8}$/iu, "Hex colour without #")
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
	.get("/:id", validate("param", idParam), async (c) =>
		c.json(toCategoryDto(await findCategory(c.req.valid("param").id)))
	)
	.post(
		"/",
		describe({ status: 201 }),
		requireRole("admin"),
		idempotent(),
		validate("json", categorySchema),
		async (c) =>
			c.json(await createCategory(c.req.valid("json"), staffActorOf(c)), 201)
	)
	.patch(
		"/:id",
		requireRole("admin"),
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
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(await deleteCategory(c.req.valid("param").id, staffActorOf(c)))
	);
