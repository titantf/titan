// /api/support/help — help center (public reads, signed-in writes, staff moderation).

import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	objectId,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { renderMarkdownWithTokens } from "../../services/core/format";
import {
	createArticle,
	getArticle,
	helpHome,
	helpTopic,
	listCategories,
	moderateArticle,
	updateArticle,
	voteArticle,
} from "../../services/support/help";
import { actorOf, line, maybeActor, numberParam, text } from "./shared";

const ARTICLE_MAX = 50_000;

const categoryId = z.union([objectId, z.null()]);
const icon = z
	.string()
	.trim()
	.max(64)
	.regex(/^[A-Za-z0-9 -]*$/u, "Letters, digits, spaces and dashes only")
	.optional();

export const articleBody = z.object({
	categoryId,
	content: text(ARTICLE_MAX),
	featured: z.boolean().optional(),
	icon,
	title: line(150),
});

export const helpRoutes = new Hono<AppEnv>()
	/** GET /help — categories (+counts, top 5), featured FAQ, my article count. */
	.get("/", async (c) => c.json(await helpHome(maybeActor(c))))
	/** GET /help/categories */
	.get("/categories", async (c) => c.json({ items: await listCategories() }))
	/** GET /help/topics/:topic?q= — topic = category id | "general" | "all" | "my" (search when q). */
	.get(
		"/topics/:topic",
		validate(
			"param",
			z.object({
				topic: z.union([objectId, z.enum(["my", "general", "all"])]),
			})
		),
		validate("query", z.object({ q: z.string().max(100).optional() })),
		async (c) =>
			c.json(
				await helpTopic(
					c.req.valid("param").topic,
					maybeActor(c),
					c.req.valid("query").q
				)
			)
	)
	/** GET /help/articles/:number?count=0 — counts a view unless count=0. */
	.get(
		"/articles/:number",
		validate("param", numberParam),
		validate("query", z.object({ count: z.enum(["0", "1"]).optional() })),
		async (c) =>
			c.json(
				await getArticle(c.req.valid("param").number, maybeActor(c), {
					countView: c.req.valid("query").count !== "0",
				})
			)
	)
	/** POST /help/articles — staff publish directly; players' go to review. */
	.post(
		"/articles",
		describe({ status: 201 }),
		requireUser,
		rateLimit({ key: "support.help.create", max: 5, windowMs: 60 * 60_000 }),
		idempotent(),
		validate("json", articleBody),
		async (c) =>
			c.json(await createArticle(actorOf(c), c.req.valid("json")), 201)
	)
	/** PATCH /help/articles/:number — staff edit. */
	.patch(
		"/articles/:number",
		requireRole("mod"),
		idempotent(),
		validate("param", numberParam),
		validate("json", articleBody.partial()),
		async (c) =>
			c.json(
				await updateArticle(
					c.req.valid("param").number,
					actorOf(c),
					c.req.valid("json")
				)
			)
	)
	/** POST /help/articles/:number/moderate { action: approve|reject|restore } — reject = delete. */
	.post(
		"/articles/:number/moderate",
		requireRole("mod"),
		idempotent(),
		validate("param", numberParam),
		validate(
			"json",
			z.object({
				action: z.enum(["approve", "reject", "restore"]),
				/** Required for reject (stored in the audit log, sent to the author). */
				reason: z.string().trim().min(3).max(500).optional(),
			})
		),
		async (c) =>
			c.json(
				await moderateArticle(
					c.req.valid("param").number,
					actorOf(c),
					c.req.valid("json").action,
					c.req.valid("json").reason
				)
			)
	)
	/** PUT /help/articles/:number/vote { response: 0 bad | 1 good | 2 fair } */
	.put(
		"/articles/:number/vote",
		requireUser,
		rateLimit({
			key: "support.help.vote",
			max: 30,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("param", numberParam),
		validate(
			"json",
			z.object({
				response: z.union([z.literal(0), z.literal(1), z.literal(2)]),
			})
		),
		async (c) =>
			c.json(
				await voteArticle(
					c.req.valid("param").number,
					actorOf(c),
					c.req.valid("json").response
				)
			)
	)
	/** POST /help/preview { markdown } → { html } (replaces preview_format.php). */
	.post(
		"/preview",
		requireUser,
		rateLimit({
			key: "support.preview",
			max: 120,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("json", z.object({ markdown: z.string().max(ARTICLE_MAX) })),
		async (c) =>
			c.json({
				html: await renderMarkdownWithTokens(c.req.valid("json").markdown),
			})
	);
