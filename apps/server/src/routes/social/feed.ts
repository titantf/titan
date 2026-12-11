// Activity feed endpoints: posts, comments, likes, subscriptions, preview, home.

import { FEED_SCOPES } from "@hype/contracts/news";
import {
	COMMENT_MAX_LENGTH,
	contentBodySchema,
	likeBodySchema,
	POST_MAX_LENGTH,
	subscriptionBodySchema,
} from "@hype/contracts/social";
import { PostModel } from "@hype/db";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	notFound,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import { hiddenPostKinds } from "../../services/core/flag-hidden";
import { renderMarkdownWithTokens } from "../../services/core/format";
import { newsHighlights } from "../../services/social/blog";
import {
	addComment,
	deleteComment,
	listComments,
	postParticipants,
	setCommentLike,
} from "../../services/social/comments";
import {
	communityStats,
	onlineWebUsers,
} from "../../services/social/directory";
import {
	latestPostId,
	listFeed,
	listFeedAfter,
} from "../../services/social/feed";
import { isDisplayablePost } from "../../services/social/post-visibility";
import {
	createPost,
	deletePost,
	editPost,
	getVisiblePost,
	POST_FIELDS,
	serializePosts,
	setPostLike,
	setPostSubscription,
} from "../../services/social/posts";
import { resolveProfile } from "../../services/social/profiles";
import { actorOf, viewerOf } from "./context";

const idParam = z.object({ id: objectId });
const contentBody = contentBodySchema;
/** A comment, and optionally the comment it answers. */
const commentBody = contentBody(COMMENT_MAX_LENGTH).extend({
	replyTo: objectId.optional(),
});

const feedQuery = cursorQuerySchema.extend({
	/** Poll for posts newer than this post id (replaces load_new_posts / get_latest_postid). */
	after: objectId.optional(),
	/** Profile timeline: author key (SteamID64 etc.). */
	author: z.string().max(64).optional(),
	scope: z.enum(FEED_SCOPES).default("all"),
});

let homeCache: { at: number; data: unknown } | null = null;
/** Legacy api/home.php regenerated the right panel every ~60 s. */
const HOME_TTL_MS = 60_000;

export const feedRoutes = new Hono<AppEnv>()
	/** GET /feed?cursor&limit&scope&author — newest first; `after=<postId>` polls for newer posts. */
	.get("/feed", validate("query", feedQuery), async (c) => {
		const q = c.req.valid("query");
		const viewer = viewerOf(c);
		let authorId: string | undefined;
		if (q.author) {
			const ref = await resolveProfile(q.author);
			if (!ref) {
				return c.json({ items: [], nextCursor: null });
			}
			authorId = String(ref.userId);
		}
		if (q.after) {
			const items = await listFeedAfter(
				q.after,
				{ authorId, scope: q.scope },
				viewer
			);
			return c.json({ items, nextCursor: null });
		}
		return c.json(
			await listFeed(
				{ authorId, cursor: q.cursor, limit: q.limit, scope: q.scope },
				viewer
			)
		);
	})
	/** GET /feed/latest → { id } (get_latest_postid.php). */
	.get("/feed/latest", async (c) => c.json({ id: await latestPostId() }))
	/** POST /posts { content } (add_post.php). */
	.post(
		"/posts",
		describe({ status: 201 }),
		requireUser,
		rateLimit({ key: "social.post", max: 5, windowMs: 60_000 }),
		idempotent(),
		validate("json", contentBody(POST_MAX_LENGTH)),
		async (c) => {
			const result = await createPost(actorOf(c), c.req.valid("json").content);
			const [post] = await serializePosts(
				[await getVisiblePost(result.postId)],
				viewerOf(c)
			);
			return c.json({ post, reward: result.reward }, 201);
		}
	)
	/** GET /posts/:id → { post, participants } (posts.php + load_post.php). */
	.get("/posts/:id", validate("param", idParam), async (c) => {
		const { id } = c.req.valid("param");
		const viewer = viewerOf(c);
		const doc = await PostModel.findById(id).select(POST_FIELDS).lean();
		// A system post whose text fields are missing would read "$0"; a
		// switched-off feature's posts (community challenges) are hidden too.
		if (!(doc && isDisplayablePost(doc, await hiddenPostKinds()))) {
			throw notFound("Post not found");
		}
		const [post] = await serializePosts([doc], viewer);
		const participants =
			doc.deleted === 0
				? await postParticipants(id)
				: { commenters: [], likers: [] };
		return c.json({ participants, post });
	})
	/** PATCH /posts/:id { content } — owner edit (posts.php submit_edits). */
	.patch(
		"/posts/:id",
		requireUser,
		rateLimit({ key: "social.post.edit", max: 20, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("param", idParam),
		validate("json", contentBody(POST_MAX_LENGTH)),
		async (c) => {
			const { id } = c.req.valid("param");
			const viewer = actorOf(c);
			await editPost(viewer, id, c.req.valid("json").content);
			const [post] = await serializePosts([await getVisiblePost(id)], viewer);
			return c.json({ post });
		}
	)
	/** DELETE /posts/:id — author (deleted=1) or moderator (deleted=2). */
	.delete(
		"/posts/:id",
		requireUser,
		idempotent({ required: false }),
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			// A staff delete (deleted=2) is written to the staff log by the service.
			const deleted = await deletePost(actorOf(c), id, {
				staff: staffActorOf(c),
			});
			return c.json({ deleted });
		}
	)
	/** PUT /posts/:id/like { liked } (like_post.php, idempotent). */
	.put(
		"/posts/:id/like",
		requireUser,
		rateLimit({ key: "social.like", max: 60, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("param", idParam),
		validate("json", likeBodySchema),
		async (c) =>
			c.json(
				await setPostLike(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").liked
				)
			)
	)
	/** PUT /posts/:id/subscription { subscribed } (subscribe_post.php). */
	.put(
		"/posts/:id/subscription",
		requireUser,
		idempotent({ required: false }),
		validate("param", idParam),
		validate("json", subscriptionBodySchema),
		async (c) => {
			const subscribed = await setPostSubscription(
				actorOf(c),
				c.req.valid("param").id,
				c.req.valid("json").subscribed
			);
			return c.json({ subscribed });
		}
	)
	/** GET /posts/:id/comments (load_comments.php). */
	.get("/posts/:id/comments", validate("param", idParam), async (c) =>
		c.json({ items: await listComments(c.req.valid("param").id, viewerOf(c)) })
	)
	/** POST /posts/:id/comments { content, replyTo? } (post_comment.php). */
	.post(
		"/posts/:id/comments",
		describe({ status: 201 }),
		requireUser,
		rateLimit({ key: "social.comment", max: 10, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", commentBody),
		async (c) => {
			const { content, replyTo } = c.req.valid("json");
			return c.json(
				await addComment(actorOf(c), c.req.valid("param").id, content, replyTo),
				201
			);
		}
	)
	/** DELETE /comments/:id (delete_comment.php; + moderator removal). */
	.delete(
		"/comments/:id",
		requireUser,
		idempotent({ required: false }),
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			// A staff delete (deleted=2) is written to the staff log by the service.
			const deleted = await deleteComment(actorOf(c), id, {
				staff: staffActorOf(c),
			});
			return c.json({ deleted });
		}
	)
	/** PUT /comments/:id/like { liked } (like_comment.php). */
	.put(
		"/comments/:id/like",
		requireUser,
		rateLimit({ key: "social.like", max: 60, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("param", idParam),
		validate("json", likeBodySchema),
		async (c) =>
			c.json(
				await setCommentLike(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").liked
				)
			)
	)
	/** POST /preview { content } → { html } — server-side sanitised Markdown preview. */
	.post(
		"/preview",
		rateLimit({
			by: "ip",
			key: "social.preview",
			max: 60,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("json", z.object({ content: z.string().max(50_000) })),
		async (c) =>
			c.json({
				html: await renderMarkdownWithTokens(c.req.valid("json").content),
			})
	)
	/** GET /home → news, online web users, community stats (load_home.php parts in scope; cached 60 s). */
	.get("/home", async (c) => {
		const now = Date.now();
		if (!homeCache || now - homeCache.at > HOME_TTL_MS) {
			const [news, online, stats] = await Promise.all([
				newsHighlights(),
				onlineWebUsers(),
				communityStats(),
			]);
			homeCache = { at: now, data: { news, online, stats } };
		}
		return c.json(homeCache.data);
	});
