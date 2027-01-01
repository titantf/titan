// Forum threads/comments/categories/tags/reactions and polls.
// Mounted at /api/forum by ./index.ts. Logic lives in ../services/forum/*; this
// file only validates input (errors are ForumError → global onError).
// `Idempotency-Key` is required where a daily reward is paid or a vote is cast.
//
// Legacy → API:
//   load_threads.php            GET    /threads?feed=&category=&q=&cursor=&limit=  (search: + sort=&from=&to=)
//   load_new_threads.php        GET    /threads/new?after=&feed=&category=   (live feed polling)
//   get_latest_threadid.php     GET    /threads/latest
//   load_pinned_threads.php     GET    /threads/pinned?category=
//   forum.php (POST new_thread) POST   /threads
//   load_thread.php             GET    /threads/:id  (+ POST /threads/:id/view in ./forum/insights, GET /threads/:id/comments)
//   forum.php (submit_edits)    PATCH  /threads/:id   (+ PATCH /threads/:id/moderation for lock/pin)
//   delete_thread.php           DELETE /threads/:id
//   subscribe_thread.php        POST   /threads/:id/subscription (toggle; PUT sets state; ./forum/notify-level)
//   react_thread.php            POST   /threads/:id/reactions (toggle; PUT sets state; replies in ./forum/comment-reactions)
//   vote_poll.php               POST   /threads/:id/poll/vote
//   thread_comment.php          POST   /threads/:id/comments
//   like_forum_comment.php      POST   /comments/:id/like (toggle; PUT sets state)
//   delete_forum_comment.php    DELETE /comments/:id  (+ PATCH in ./forum/comment-edit)
//   forum.php related feed      GET    /threads/:id/related
//   forum.php categories        GET    /categories, GET /categories/:id (+ admin CRUD)
//   load_markdown.php           GET    /emotes, GET /mentions?q=, POST /preview
//   rss_forum.php               GET    /rss
import { reactionBodySchema } from "@hype/contracts/reactions";
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../env.server";
import {
	type AppContext,
	type AppEnv,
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
	createComment,
	deleteComment,
	listComments,
	toggleCommentLike,
} from "../services/forum/comments";
import { getThreadDetail } from "../services/forum/detail";
import { emotePicker } from "../services/forum/emotes";
import {
	latestThreadId,
	latestThreads,
	listThreads,
	newThreadsAfter,
	pinnedThreads,
} from "../services/forum/feeds";
import {
	buildRenderContext,
	renderForumMarkdown,
} from "../services/forum/format";
import { searchMentions } from "../services/forum/mentions";
import { votePoll } from "../services/forum/polls";
import { toggleReaction } from "../services/forum/reactions";
import { relatedThreads } from "../services/forum/related";
import type { Viewer } from "../services/forum/shared";
import {
	createThread,
	deleteThread,
	editThread,
	moderateThread,
} from "../services/forum/threads";
import { forumAnswerRoutes } from "./forum/answer";
import { forumAwardRoutes } from "./forum/awards";
import { forumCategoryRoutes } from "./forum/categories";
import { forumCommentEditRoutes } from "./forum/comment-edit";
import { forumCommentReactionRoutes } from "./forum/comment-reactions";
import { commentsQuery } from "./forum/comments-query";
import { categoryParam, feedQuerySchema } from "./forum/feed-query";
import { forumInsightRoutes } from "./forum/insights";
import { forumNotifyLevelRoutes } from "./forum/notify-level";
import { idParam, PUBLIC_ID_RE, text, wholeText } from "./forum/shared";
import { forumStaffRoutes } from "./forum/staff";
import { forumThreadOptionRoutes } from "./forum/thread-options";
import { pollChoiceShape } from "./poll-schema";

/* --------------------------------- helpers -------------------------------- */

const TRAILING_SLASH = /\/$/;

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

const threadSchema = z.object({
	allowReactions: z.boolean().optional(),
	locked: z.boolean().optional(),
	message: wholeText(30_000).refine(Boolean, { message: "Content required" }),
	pinned: z.boolean().optional(),
	...pollChoiceShape,
	tagIds: z.array(objectId).max(10).default([]),
	title: text(200).refine(Boolean, { message: "Title required" }),
});
/** An edit without `tagIds` leaves the categories as they are. */
const threadEditSchema = threadSchema
	.omit({ poll: true })
	.extend({ tagIds: z.array(objectId).max(10).optional() });

const MINUTE = 60_000;

const TAGS = ["forum"];

/** Retry-sensitive: daily reward / vote — clients must send a key. */
const once = () => idempotent();
/** Toggles, edits and deletes: a key makes retries safe; optional for old clients. */
const onceIfKeyed = () => idempotent({ required: false });

const commentSchema = z.object({
	content: wholeText(10_000),
	replyTo: z.string().regex(PUBLIC_ID_RE).nullish(),
});

/* --------------------------------- routes --------------------------------- */

export const forumRoutes = new Hono<AppEnv>()
	/* --------- categories (./forum/categories), staff (./forum/staff) -------- */
	.route("/categories", forumCategoryRoutes)
	.route("/staff", forumStaffRoutes)
	/* ---- thread views + insights, author and staff only (./forum/insights) --- */
	.route("/", forumInsightRoutes)
	.route("/", forumCommentEditRoutes)
	.route("/", forumCommentReactionRoutes)
	.route("/", forumThreadOptionRoutes)
	.route("/", forumAnswerRoutes)
	.route("/", forumAwardRoutes)
	.route("/", forumNotifyLevelRoutes)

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
		async (c) =>
			c.json(
				await newThreadsAfter({ ...c.req.valid("query"), viewer: viewerOf(c) })
			)
	)
	.get("/threads/latest", async (c) =>
		c.json({ id: await latestThreadId(viewerOf(c)) })
	)
	.get(
		"/threads/pinned",
		validate("query", z.object({ category: categoryParam })),
		async (c) =>
			c.json({
				items: await pinnedThreads(viewerOf(c), c.req.valid("query").category),
			})
	)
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
		validate("json", threadEditSchema),
		async (c) =>
			c.json(
				await editThread(
					requireViewer(c),
					c.req.valid("param").id,
					c.req.valid("json"),
					staffActorOf(c)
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
		"/threads/:id/reactions",
		describe({
			summary: "Toggle an emote reaction (adding pays the daily react reward)",
			tags: TAGS,
		}),
		requireUser,
		rateLimit({ key: "forum.react", max: 30, windowMs: MINUTE }),
		once(),
		validate("param", idParam),
		validate("json", reactionBodySchema.pick({ emoteId: true })),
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
		validate("json", reactionBodySchema),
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
		c.json(await relatedThreads(c.req.valid("param").id, viewerOf(c)))
	)

	/* ------------------------------- comments ------------------------------- */
	.get(
		"/threads/:id/comments",
		validate("param", idParam),
		validate("query", commentsQuery),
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
			key: "forum.preview",
			max: 120,
			store: "memory",
			windowMs: MINUTE,
		}),
		validate("json", z.object({ content: text(30_000) })),
		async (c) => {
			const { content } = c.req.valid("json");
			const ctx = await buildRenderContext([content]);
			const authorId = viewerOf(c)?.id;
			return c.json({ html: renderForumMarkdown(content, ctx, { authorId }) });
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
					return `<item><title>${escapeHtml(`${t.title} - by ${t.author.name}`)}</title><link>${link}</link><guid isPermaLink="true">${link}</guid><description>${escapeHtml(escapeHtml(t.excerpt))}</description><pubDate>${new Date(t.createdAt).toUTCString()}</pubDate></item>`;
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
