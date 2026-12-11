// Work package: forum
//
// Forum threads/comments/categories/tags/reactions and polls.
// Mounted at /api/forum by ./index.ts (pre-wired). Business logic lives in
// ../services/forum/*; this file only validates input (errors are
// ForumError → global onError). Retry-sensitive mutations take an
// `Idempotency-Key` (required where a daily reward is paid or a vote is cast).
//
// Legacy → API:
//   load_threads.php            GET    /threads?feed=&category=&q=&cursor=&limit=
//   load_new_threads.php        GET    /threads/new?after=&feed=&category=   (live feed polling)
//   get_latest_threadid.php     GET    /threads/latest
//   load_pinned_threads.php     GET    /threads/pinned
//   forum.php (POST new_thread) POST   /threads
//   load_thread.php             GET    /threads/:id  (+ POST /threads/:id/view, GET /threads/:id/comments)
//   forum.php (submit_edits)    PATCH  /threads/:id   (+ PATCH /threads/:id/moderation for lock/pin)
//   delete_thread.php           DELETE /threads/:id
//   subscribe_thread.php        POST   /threads/:id/subscription (toggle; PUT sets state)
//   react_thread.php            POST   /threads/:id/reactions (toggle; PUT sets state)
//   vote_poll.php               POST   /threads/:id/poll/vote
//   thread_comment.php          POST   /threads/:id/comments
//   like_forum_comment.php      POST   /comments/:id/like (toggle; PUT sets state)
//   delete_forum_comment.php    DELETE /comments/:id
//   forum.php related feed      GET    /threads/:id/related
//   forum.php categories        GET    /categories, GET /categories/:id (+ admin CRUD)
//   load_markdown.php           GET    /emotes, GET /mentions?q=, POST /preview
//   rss_forum.php               GET    /rss
import { THREAD_FEEDS } from "@hype/contracts/forum";
import { POLL_DURATIONS, POLL_MAX_OPTIONS, POLL_MIN_OPTIONS } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../env.server";
import type { AppContext, AppEnv } from "../lib/http";
import {
	cacheFor,
	currentProfile,
	currentUser,
	objectId,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { escapeHtml } from "../lib/sanitize";
import { staffActorOf } from "../lib/staff-audit";
import {
	COMMENTS_DEFAULT_LIMIT,
	COMMENTS_MAX_LIMIT,
	createComment,
	deleteComment,
	listComments,
	toggleCommentLike,
} from "../services/forum/comments";
import { getThreadDetail } from "../services/forum/detail";
import { emotePicker } from "../services/forum/emotes";
import {
	feedCursorSchema,
	latestThreadId,
	latestThreads,
	listThreads,
	newThreadsAfter,
	pinnedThreads,
	relatedThreads,
} from "../services/forum/feeds";
import {
	buildRenderContext,
	renderForumMarkdown,
} from "../services/forum/format";
import { searchMentions } from "../services/forum/mentions";
import { votePoll } from "../services/forum/polls";
import { toggleReaction } from "../services/forum/reactions";
import type { Viewer } from "../services/forum/shared";
import {
	createThread,
	deleteThread,
	editThread,
	moderateThread,
	recordView,
	toggleSubscription,
} from "../services/forum/threads";
import { forumCategoryRoutes } from "./forum/categories";
import { idParam, PUBLIC_ID_RE, text } from "./forum/shared";
import { forumStaffRoutes } from "./forum/staff";

/* --------------------------------- helpers -------------------------------- */

const TRAILING_SLASH = /\/$/u;

const categoryParam = z
	.union([z.literal("all"), z.string().regex(PUBLIC_ID_RE, "Invalid category")])
	.optional()
	.transform((v) => (v === "all" ? undefined : v));

function viewerOf(c: AppContext): Viewer | null {
	const user = c.get("user");
	if (!user) {
		return null;
	}
	return {
		id: user.id,
		role: user.role ?? "user",
		steamId:
			(user.steamId as string | undefined) ?? c.get("profile")?.steamId ?? null,
	};
}

function requireViewer(c: AppContext): Viewer {
	const user = currentUser(c);
	return viewerOf(c) ?? { id: user.id, role: "user", steamId: null };
}

/** Signed-in viewer with a SteamID (needed to author content). */
function requireAuthor(c: AppContext): Viewer & { steamId: string } {
	const viewer = requireViewer(c);
	return { ...viewer, steamId: viewer.steamId ?? currentProfile(c).steamId };
}

const pollSchema = z.object({
	length: z
		.number()
		.int()
		.refine((n) => (POLL_DURATIONS as readonly number[]).includes(n), {
			message: "Invalid poll duration",
		}),
	options: z
		.array(text(200))
		.max(POLL_MAX_OPTIONS)
		.transform((list) => list.filter(Boolean))
		.refine((list) => list.length >= POLL_MIN_OPTIONS, {
			message: `A poll needs at least ${POLL_MIN_OPTIONS} options`,
		}),
	question: text(300).refine(Boolean, { message: "Poll question required" }),
});

const threadSchema = z.object({
	locked: z.boolean().optional(),
	message: text(30_000).refine(Boolean, { message: "Content required" }),
	pinned: z.boolean().optional(),
	poll: pollSchema.nullish(),
	tagIds: z.array(objectId).max(10).default([]),
	title: text(200).refine(Boolean, { message: "Title required" }),
});

const MINUTE = 60_000;

const TAGS = ["forum"];

/** Retry-sensitive: daily reward / vote — clients must send a key. */
const once = () => idempotent();
/** Toggles, edits and deletes: a key makes retries safe; optional for old clients. */
const onceIfKeyed = () => idempotent({ required: false });

const commentSchema = z.object({
	content: text(10_000),
	replyTo: z.string().regex(PUBLIC_ID_RE).nullish(),
});

const feedQuerySchema = feedCursorSchema.extend({
	category: categoryParam,
	feed: z.enum(THREAD_FEEDS).default("new"),
	q: z.string().max(200).optional(),
});

/* --------------------------------- routes --------------------------------- */

export const forumRoutes = new Hono<AppEnv>()
	/* --------- categories (./forum/categories), staff (./forum/staff) -------- */
	.route("/categories", forumCategoryRoutes)
	.route("/staff", forumStaffRoutes)

	/* -------------------------------- threads ------------------------------- */
	.get(
		"/threads",
		describe({
			summary:
				"Thread feed (cursor pagination: { items, nextCursor, category })",
			tags: TAGS,
		}),
		validate("query", feedQuerySchema),
		async (c) => {
			const query = c.req.valid("query");
			return c.json(await listThreads({ ...query, viewer: viewerOf(c) }));
		}
	)
	.get(
		"/threads/new",
		validate(
			"query",
			z.object({
				after: objectId.optional(),
				category: categoryParam,
				feed: z.enum(["new", "recent"]).default("new"),
			})
		),
		async (c) => c.json(await newThreadsAfter(c.req.valid("query")))
	)
	.get("/threads/latest", async (c) => c.json({ id: await latestThreadId() }))
	.get("/threads/pinned", async (c) => c.json({ items: await pinnedThreads() }))
	.post(
		"/threads",
		describe({
			status: 201,
			summary: "Create a thread (pays the daily forum-thread reward)",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "forum.thread.create", max: 5, windowMs: 10 * MINUTE }),
		once(),
		validate("json", threadSchema),
		async (c) =>
			c.json(await createThread(requireAuthor(c), c.req.valid("json")), 201)
	)
	.get("/threads/:id", validate("param", idParam), async (c) =>
		c.json(await getThreadDetail(c.req.valid("param").id, viewerOf(c)))
	)
	.patch(
		"/threads/:id",
		requireUser,
		rateLimit({ key: "forum.thread.edit", max: 20, windowMs: 10 * MINUTE }),
		onceIfKeyed(),
		validate("param", idParam),
		validate("json", threadSchema.omit({ poll: true })),
		async (c) =>
			c.json(
				await editThread(
					requireViewer(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)
	.delete(
		"/threads/:id",
		requireUser,
		onceIfKeyed(),
		validate("param", idParam),
		async (c) =>
			c.json(
				await deleteThread(
					requireViewer(c),
					c.req.valid("param").id,
					staffActorOf(c)
				)
			)
	)
	.patch(
		"/threads/:id/moderation",
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate(
			"json",
			z.object({
				locked: z.boolean().optional(),
				pinned: z.boolean().optional(),
			})
		),
		async (c) =>
			c.json(
				await moderateThread(
					c.req.valid("param").id,
					c.req.valid("json"),
					staffActorOf(c)
				)
			)
	)
	.post(
		"/threads/:id/view",
		requireUser,
		validate("param", idParam),
		async (c) =>
			c.json(await recordView(requireViewer(c), c.req.valid("param").id))
	)
	.post(
		"/threads/:id/subscription",
		requireUser,
		rateLimit({ key: "forum.subscribe", max: 30, windowMs: MINUTE }),
		onceIfKeyed(),
		validate("param", idParam),
		async (c) =>
			c.json(
				await toggleSubscription(requireViewer(c), c.req.valid("param").id)
			)
	)
	/** PUT /threads/:id/subscription { subscribed } — explicit state, retry-safe. */
	.put(
		"/threads/:id/subscription",
		requireUser,
		rateLimit({ key: "forum.subscribe", max: 30, windowMs: MINUTE }),
		onceIfKeyed(),
		validate("param", idParam),
		validate("json", z.object({ subscribed: z.boolean() })),
		async (c) =>
			c.json(
				await toggleSubscription(
					requireViewer(c),
					c.req.valid("param").id,
					c.req.valid("json").subscribed
				)
			)
	)
	.post(
		"/threads/:id/reactions",
		describe({
			summary: "Toggle an emote reaction (adding pays the daily react reward)",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "forum.react", max: 30, windowMs: MINUTE }),
		once(),
		validate("param", idParam),
		validate("json", z.object({ emoteId: objectId })),
		async (c) => {
			const viewer = requireViewer(c);
			const name = c.get("profile")?.name || c.get("user")?.name;
			return c.json(
				await toggleReaction(
					{ ...viewer, name },
					c.req.valid("param").id,
					c.req.valid("json").emoteId
				)
			);
		}
	)
	.put(
		"/threads/:id/reactions",
		describe({
			summary:
				"Set an emote reaction on or off (adding pays the daily react reward); retry-safe",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "forum.react", max: 30, windowMs: MINUTE }),
		onceIfKeyed(),
		validate("param", idParam),
		validate("json", z.object({ emoteId: objectId, reacted: z.boolean() })),
		async (c) => {
			const viewer = requireViewer(c);
			const name = c.get("profile")?.name || c.get("user")?.name;
			const body = c.req.valid("json");
			return c.json(
				await toggleReaction(
					{ ...viewer, name },
					c.req.valid("param").id,
					body.emoteId,
					body.reacted
				)
			);
		}
	)
	.post(
		"/threads/:id/poll/vote",
		describe({ summary: "Vote on the thread's poll (once)", tags: TAGS }),
		requireUser,
		rateLimit({ key: "forum.vote", max: 20, windowMs: MINUTE }),
		once(),
		validate("param", idParam),
		validate("json", z.object({ optionId: objectId })),
		async (c) =>
			c.json(
				await votePoll(
					requireViewer(c),
					c.req.valid("param").id,
					c.req.valid("json").optionId
				)
			)
	)
	.get("/threads/:id/related", validate("param", idParam), async (c) =>
		c.json(await relatedThreads(c.req.valid("param").id))
	)

	/* ------------------------------- comments ------------------------------- */
	.get(
		"/threads/:id/comments",
		validate("param", idParam),
		validate(
			"query",
			z.object({
				cursor: z.string().max(512).optional(),
				limit: z.coerce
					.number()
					.int()
					.min(1)
					.max(COMMENTS_MAX_LIMIT)
					.default(COMMENTS_DEFAULT_LIMIT),
			})
		),
		async (c) =>
			c.json(
				await listComments(
					c.req.valid("param").id,
					viewerOf(c),
					c.req.valid("query")
				)
			)
	)
	.post(
		"/threads/:id/comments",
		describe({
			status: 201,
			summary: "Comment on a thread (pays the daily forum-comment reward)",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "forum.comment", max: 6, windowMs: MINUTE }),
		once(),
		validate("param", idParam),
		validate("json", commentSchema),
		async (c) =>
			c.json(
				await createComment(
					requireAuthor(c),
					c.req.valid("param").id,
					c.req.valid("json")
				),
				201
			)
	)
	.delete(
		"/comments/:id",
		requireUser,
		onceIfKeyed(),
		validate("param", idParam),
		async (c) =>
			c.json(
				await deleteComment(
					requireViewer(c),
					c.req.valid("param").id,
					staffActorOf(c)
				)
			)
	)
	.post(
		"/comments/:id/like",
		requireUser,
		rateLimit({ key: "forum.like", max: 30, windowMs: MINUTE }),
		onceIfKeyed(),
		validate("param", idParam),
		async (c) =>
			c.json(await toggleCommentLike(requireViewer(c), c.req.valid("param").id))
	)
	/** PUT /comments/:id/like { liked } — explicit state, retry-safe. */
	.put(
		"/comments/:id/like",
		requireUser,
		rateLimit({ key: "forum.like", max: 30, windowMs: MINUTE }),
		onceIfKeyed(),
		validate("param", idParam),
		validate("json", z.object({ liked: z.boolean() })),
		async (c) =>
			c.json(
				await toggleCommentLike(
					requireViewer(c),
					c.req.valid("param").id,
					c.req.valid("json").liked
				)
			)
	)

	/* ------------------------------ editor bits ----------------------------- */
	.get("/emotes", async (c) => c.json(await emotePicker(c.get("user")?.id)))
	.get(
		"/mentions",
		requireUser,
		rateLimit({
			key: "forum.mentions",
			max: 60,
			store: "memory",
			windowMs: MINUTE,
		}),
		validate("query", z.object({ q: z.string().max(64).default("") })),
		async (c) => c.json({ items: await searchMentions(c.req.valid("query").q) })
	)
	.post(
		"/preview",
		rateLimit({
			by: "ip",
			key: "forum.preview",
			max: 120,
			store: "memory",
			windowMs: MINUTE,
		}),
		validate("json", z.object({ content: text(30_000) })),
		async (c) => {
			const { content } = c.req.valid("json");
			const ctx = await buildRenderContext([content]);
			return c.json({ html: renderForumMarkdown(content, ctx) });
		}
	)

	/* ---------------------------------- rss --------------------------------- */
	.get(
		"/rss",
		describe({
			contentType: "application/rss+xml",
			summary: "Latest forum threads (RSS 2.0)",
		}),
		async (c) => {
			const items = await latestThreads(5);
			const base = ENV.BETTER_AUTH_URL.replace(TRAILING_SLASH, "");
			const entries = items
				.map((t) => {
					const link = escapeHtml(`${base}/forum/thread/${t.id}`);
					return `<item><title>${escapeHtml(`${t.title} - by ${t.author.name}`)}</title><link>${link}</link><guid isPermaLink="true">${link}</guid><description>${escapeHtml(t.excerpt)}</description><pubDate>${new Date(t.createdAt).toUTCString()}</pubDate></item>`;
				})
				.join("");
			const self = escapeHtml(`${base}/api/forum/rss`);
			const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>Forum</title><link>${escapeHtml(`${base}/forum`)}</link><atom:link href="${self}" rel="self" type="application/rss+xml"/><description>Latest forum threads</description>${entries}</channel></rss>`;
			cacheFor(c, 300);
			return c.body(xml, 200, {
				"Content-Type": "application/rss+xml; charset=utf-8",
			});
		}
	);
