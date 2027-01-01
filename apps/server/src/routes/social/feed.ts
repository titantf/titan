// Activity feed endpoints: posts, comments, likes, subscriptions, preview, home.
// Reading the feed itself is in ./feed-list.

import { COMMENT_PAGE_TYPES } from "@hype/contracts/comment-pages";
import { POST_LIKES_PAGE, postLikesPageSchema } from "@hype/contracts/follows";
import {
	linkCardChoiceSchema,
	linkCardEditSchema,
} from "@hype/contracts/link-card-schemas";
import {
	addedCommentSchema,
	approvedReplySchema,
	COMMENT_MAX_LENGTH,
	contentBodySchema,
	droppedReplySchema,
	likeBodySchema,
	POST_MAX_LENGTH,
	pageCommentsResponseSchema,
	postOptionsBodySchema,
	postOptionsResponseSchema,
	quoteChoiceSchema,
	replyOptionsSchema,
	replyThreadResponseSchema,
	subscriptionBodySchema,
} from "@hype/contracts/social";
import {
	PostModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
	WITH_PAGE_THREADS,
} from "@hype/db";
import { cursorQuerySchema, MAX_LIMIT } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import {
	type AppEnv,
	notFound,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import { renderMarkdownWithTokens } from "../../services/core/format";
import { guildPostAccess } from "../../services/guilds/post-access";
import { newsHighlights } from "../../services/social/blog";
import {
	listCommentsPage,
	readReplyThread,
} from "../../services/social/comment-list";
import {
	addComment,
	deleteComment,
	setCommentLike,
} from "../../services/social/comments";
import {
	communityStats,
	onlineWebUsers,
} from "../../services/social/directory";
import {
	addPageComment,
	listPageComments,
} from "../../services/social/page-comments";
import { approveReply, dropReply } from "../../services/social/pending-replies";
import { editPost } from "../../services/social/post-edit";
import { listPostLikers } from "../../services/social/post-likers";
import {
	setPostLike,
	setPostSubscription,
} from "../../services/social/post-reactions";
import { isDisplayablePost } from "../../services/social/post-visibility";
import {
	createPost,
	deletePost,
	getVisiblePost,
	POST_FIELDS,
	serializePosts,
	setPostOptions,
} from "../../services/social/posts";
import { insightsRole } from "../../services/social/viewer";
import { pollChoiceShape } from "../poll-schema";
import { actorOf, viewerOf } from "./context";
import { feedListRoutes } from "./feed-list";
import { reactionRoutes } from "./reactions";

const idParam = z.object({ id: objectId });
const contentBody = contentBodySchema;
/** A page that is no post: its kind, and its id, number or name (#1636). */
const pageParam = z.object({
	type: z.enum(COMMENT_PAGE_TYPES),
	id: z.string().trim().min(1).max(100),
});
/** A comment, and optionally the comment it answers. */
const commentBody = contentBody(COMMENT_MAX_LENGTH).extend({
	replyTo: objectId.optional(),
});

/** Comments older than the ones already read (#4471). */
const olderQuery = cursorQuerySchema.pick({ cursor: true });

/** A page of a post's Likes list. */
const likesQuery = cursorQuerySchema.extend({
	limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(POST_LIKES_PAGE),
});

let homeCache: { at: number; data: unknown } | null = null;
/** Legacy api/home.php regenerated the right panel every ~60 s. */
const HOME_TTL_MS = 60_000;

export const feedRoutes = new Hono<AppEnv>()
	.route("/", feedListRoutes)
	.route("/", reactionRoutes)
	/** POST /posts { content, poll?, quotedPostId? } (add_post.php; a quote: #789). */
	.post(
		"/posts",
		describe({ status: 201 }),
		requireUser,
		rateLimit({ key: "social.post", max: 5, windowMs: 60_000 }),
		idempotent(),
		validate(
			"json",
			contentBody(POST_MAX_LENGTH)
				.extend(replyOptionsSchema.shape)
				.extend(linkCardChoiceSchema.shape)
				.extend(pollChoiceShape)
				.extend(quoteChoiceSchema.shape)
		),
		async (c) => {
			const viewer = actorOf(c);
			const { content, ...options } = c.req.valid("json");
			const result = await createPost(viewer, content, undefined, options);
			const [post] = await serializePosts(
				[await getVisiblePost(result.postId, viewer)],
				viewer
			);
			return c.json({ post, reward: result.reward }, 201);
		}
	)
	/**
	 * GET /posts/:id → { post, insights }: as whom the viewer reads its Insights;
	 * who liked it is the likes dialog's own call.
	 */
	.get("/posts/:id", validate("param", idParam), async (c) => {
		const { id } = c.req.valid("param");
		const viewer = viewerOf(c);
		const doc = await PostModel.findById(id, POST_FIELDS, {
			...WITH_GUILD_ONLY,
			...WITH_GUESTBOOK,
			// The page of a comment thread (#1636): the client goes on to it.
			...WITH_PAGE_THREADS,
		}).lean();
		// A system post whose text fields are missing would read "$0".
		if (!(doc && isDisplayablePost(doc))) {
			throw notFound("Post not found");
		}
		// A guild-only post (removed ones too) is there for its members and staff,
		// one in the guestbook of a private profile for the owner and staff.
		if ((await guildPostAccess(doc, viewer)) === "none") {
			throw notFound("Post not found");
		}
		const [post] = await serializePosts([doc], viewer);
		return c.json({
			insights: post?.deleted === 0 ? insightsRole(doc.authorId, viewer) : null,
			post,
		});
	})
	/** PATCH /posts/:id { content, linkCard? } — owner edit (posts.php submit_edits). */
	.patch(
		"/posts/:id",
		requireUser,
		rateLimit({ key: "social.post.edit", max: 20, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("param", idParam),
		validate(
			"json",
			contentBody(POST_MAX_LENGTH).extend(linkCardEditSchema.shape)
		),
		async (c) => {
			const { id } = c.req.valid("param");
			const viewer = actorOf(c);
			const { content, linkCard } = c.req.valid("json");
			await editPost(viewer, id, content, { linkCard });
			const [post] = await serializePosts(
				[await getVisiblePost(id, viewer)],
				viewer
			);
			return c.json({ post });
		}
	)
	/**
	 * PATCH /posts/:id/options { replyAudience?, approveReplies?, allowReactions?,
	 * guildOnly? } — the author changes who may reply and quote, approval,
	 * reactions (#6345), and a guild page post's audience (#788).
	 */
	.patch(
		"/posts/:id/options",
		requireUser,
		rateLimit({ key: "social.post.edit", max: 20, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("param", idParam),
		validate("json", postOptionsBodySchema),
		describe({
			response: postOptionsResponseSchema,
			summary: "Change who can reply to a post and whether people can react",
		}),
		async (c) => {
			const { id } = c.req.valid("param");
			const viewer = actorOf(c);
			await setPostOptions(viewer, id, c.req.valid("json"));
			const [post] = await serializePosts(
				[await getVisiblePost(id, viewer)],
				viewer
			);
			return c.json({
				options: {
					allowReactions: post?.allowReactions ?? false,
					approveReplies: post?.approveReplies ?? false,
					guildOnly: post?.guild ? post.guild.only : null,
					replyAudience: post?.replyAudience ?? "anyone",
				},
			});
		}
	)
	/** POST /pending-replies/:id/approve — the post's author lets a held reply in (#788). */
	.post(
		"/pending-replies/:id/approve",
		requireUser,
		rateLimit({ key: "social.comment.review", max: 60, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("param", idParam),
		describe({
			response: approvedReplySchema,
			summary: "Approve a held reply",
		}),
		async (c) =>
			c.json({
				comment: await approveReply(actorOf(c), c.req.valid("param").id),
			})
	)
	/** DELETE /pending-replies/:id — the post's author declines it, or its writer takes it back. */
	.delete(
		"/pending-replies/:id",
		requireUser,
		rateLimit({ key: "social.comment.review", max: 60, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("param", idParam),
		describe({
			response: droppedReplySchema,
			summary: "Decline or withdraw a held reply",
		}),
		async (c) => {
			await dropReply(actorOf(c), c.req.valid("param").id);
			return c.json({ dropped: true });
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
	/** GET /posts/:id/likes?cursor: who liked it, the Likes list (#800). */
	.get(
		"/posts/:id/likes",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: postLikesPageSchema,
			summary:
				"Who liked a post: players you follow first, then everyone, newest first",
			tags: ["social"],
		}),
		validate("param", idParam),
		validate("query", likesQuery),
		async (c) =>
			c.json(
				await listPostLikers(
					c.req.valid("param").id,
					c.req.valid("query"),
					viewerOf(c)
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
	.get(
		"/posts/:id/comments",
		validate("param", idParam),
		validate("query", olderQuery),
		async (c) =>
			c.json(
				await listCommentsPage(
					c.req.valid("param").id,
					viewerOf(c),
					c.req.valid("query").cursor
				)
			)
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
	/** GET /pages/:type/:id/comments: the comments of a page that is no post (#1636). */
	.get(
		"/pages/:type/:id/comments",
		validate("param", pageParam),
		validate("query", olderQuery),
		describe({
			response: pageCommentsResponseSchema,
			summary: "Comments of a page",
		}),
		async (c) => {
			const { id, type } = c.req.valid("param");
			const { cursor } = c.req.valid("query");
			return c.json(await listPageComments(type, id, viewerOf(c), cursor));
		}
	)
	/** POST /pages/:type/:id/comments { content, replyTo? }. */
	.post(
		"/pages/:type/:id/comments",
		describe({
			response: addedCommentSchema,
			status: 201,
			summary: "Comment on a page",
		}),
		requireUser,
		rateLimit({ key: "social.comment", max: 10, windowMs: 60_000 }),
		idempotent(),
		validate("param", pageParam),
		validate("json", commentBody),
		async (c) => {
			const { id, type } = c.req.valid("param");
			const { content, replyTo } = c.req.valid("json");
			return c.json(
				await addPageComment(actorOf(c), type, id, content, replyTo),
				201
			);
		}
	)
	/** GET /comments/:id: the comment, its post, what it answers and its replies (#1416). */
	.get(
		"/comments/:id",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: replyThreadResponseSchema,
			summary: "One comment with its post, what it answers and its replies",
			tags: ["social"],
		}),
		validate("param", idParam),
		validate("query", olderQuery),
		async (c) =>
			c.json(
				await readReplyThread(
					c.req.valid("param").id,
					viewerOf(c),
					c.req.valid("query").cursor
				)
			)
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
			key: "social.preview",
			max: 60,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("json", z.object({ content: z.string().max(50_000) })),
		async (c) =>
			c.json({
				html: await renderMarkdownWithTokens(
					c.req.valid("json").content,
					viewerOf(c)?.id
				),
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
