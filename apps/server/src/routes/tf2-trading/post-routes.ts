// The routes listings and classifieds share, added to each kind's router
// after its own fixed paths (/book and the like must come before /:id):
//
//   GET    /mine                the caller's posts of the kind, hidden ones too
//   GET    /:id                 one post (a hidden one only for owner and mods)
//   POST   /:id/close           close the caller's post
//   POST   /:id/bump            back to the top, once per 30 minutes, free
//   DELETE /:id                 delete the caller's post with its thread
//   POST   /:id/report          report someone else's post
//   GET    /:id/comments        the thread, oldest first
//   POST   /:id/comments        add a comment
//   PUT    /:id/bookmark        set or clear the caller's bookmark

import {
	bookmarkInputSchema,
	bookmarkStateSchema,
} from "@hype/contracts/tf2-trading/bookmarks";
import {
	commentInputSchema,
	commentListSchema,
	commentPageSchema,
	tradeCommentSchema,
} from "@hype/contracts/tf2-trading/comments";
import {
	reportInputSchema,
	reportSchema,
} from "@hype/contracts/tf2-trading/moderation";
import type { PostKind } from "@hype/contracts/tf2-trading/posts";
import {
	bumpResultSchema,
	minePostsSchema,
	postDeletedSchema,
} from "@hype/contracts/tf2-trading/posts";
import { cursorWindow } from "@hype/contracts/tf2-trading/query";
import type { Tf2PostDoc } from "@hype/db";
import type { Hono } from "hono";
import type { ZodType } from "zod";
import type { AppEnv } from "../../lib/http";
import { requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { setBookmark } from "../../services/tf2/trading/bookmarks/bookmark-service";
import {
	addComment,
	listComments,
} from "../../services/tf2/trading/comments/comment-service";
import type { TradingDeps } from "../../services/tf2/trading/deps";
import { POST_NAMES } from "../../services/tf2/trading/errors";
import { tradingDeps } from "../../services/tf2/trading/live-deps";
import { reportPost } from "../../services/tf2/trading/moderation/report-service";
import { deleteOwnPost } from "../../services/tf2/trading/posts/delete-post";
import {
	bumpPost,
	closePost,
	findPostPage,
	loadOwnPost,
	loadVisiblePost,
	stateFilter,
} from "../../services/tf2/trading/posts/post-store";
import type { PostPresenter } from "../../services/tf2/trading/posts/present";
import {
	presentAll,
	presentOne,
} from "../../services/tf2/trading/posts/present";
import { assertNotBanned } from "../chat/context";
import {
	actorOf,
	bookmarkLimit,
	commentLimit,
	idParam,
	noQuery,
	readLimit,
	reportLimit,
	steamActorOf,
	viewerOf,
	writeLimit,
} from "./shared";

export interface PostKindRoutes<T extends Tf2PostDoc, R> {
	/** Checks that must pass before a bump (the items are still owned). */
	beforeBump: (deps: TradingDeps, post: T) => Promise<void>;
	kind: PostKind;
	/** The cursor page of `schema`, for the API description. */
	pageSchema: ZodType;
	present: PostPresenter<T, R>;
	/** One post of the kind as the API returns it. */
	schema: ZodType;
}

export function addPostRoutes<T extends Tf2PostDoc, R>(
	app: Hono<AppEnv>,
	{ beforeBump, kind, pageSchema, present, schema }: PostKindRoutes<T, R>
): void {
	const name = POST_NAMES[kind].toLowerCase();

	app.get(
		"/mine",
		describe({
			response: pageSchema,
			summary: `The caller's own ${name}s, hidden ones included`,
		}),
		requireUser,
		readLimit,
		validate("query", minePostsSchema),
		async (c) => {
			const actor = actorOf(c);
			const query = c.req.valid("query");
			const page = await findPostPage<T>(
				kind,
				// SECURITY PASS: own posts only, the owner is the session user
				{ ...stateFilter(query.state), ownerId: actor.userId },
				cursorWindow(query)
			);
			return c.json({
				items: await presentAll(page.items, present, actor),
				nextCursor: page.nextCursor,
			});
		}
	);

	app.get(
		"/:id",
		describe({
			response: schema,
			summary: `One ${name} (a hidden one answers 404 to all but its owner and moderators)`,
		}),
		readLimit,
		validate("param", idParam),
		validate("query", noQuery),
		async (c) => {
			const viewer = viewerOf(c);
			const post = await loadVisiblePost<T>(
				kind,
				c.req.valid("param").id,
				viewer
			);
			return c.json(await presentOne(post, present, viewer));
		}
	);

	app.post(
		"/:id/close",
		describe({
			errors: [{ code: "POST_CLOSED", status: 409 }],
			response: schema,
			summary: `Close the caller's ${name}`,
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const actor = actorOf(c);
			const { id } = c.req.valid("param");
			const post = await loadOwnPost<T>(kind, id, actor);
			await closePost(post, tradingDeps().now());
			return c.json(
				await presentOne(await loadOwnPost<T>(kind, id, actor), present, actor)
			);
		}
	);

	app.post(
		"/:id/bump",
		describe({
			errors: [
				{ code: "BUMP_COOLDOWN", status: 429 },
				{ code: "ITEM_UNAVAILABLE", status: 409 },
				{ code: "POST_CLOSED", status: 409 },
				{ code: "POST_HIDDEN", status: 409 },
			],
			response: bumpResultSchema,
			summary: `Put the caller's ${name} back on top (once per 30 minutes, free)`,
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			assertNotBanned(c);
			const actor = actorOf(c);
			const deps = tradingDeps();
			const post = await loadOwnPost<T>(kind, c.req.valid("param").id, actor);
			return c.json(
				await bumpPost(post, deps.now(), () => beforeBump(deps, post))
			);
		}
	);

	app.delete(
		"/:id",
		describe({
			errors: [
				{ code: "POST_HIDDEN", status: 409 },
				{ code: "UNDER_REVIEW", status: 409 },
			],
			response: postDeletedSchema,
			summary: `Delete the caller's ${name} with its comments and bookmarks`,
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const actor = actorOf(c);
			const post = await loadOwnPost<T>(kind, c.req.valid("param").id, actor);
			return c.json(await deleteOwnPost(post, actor, tradingDeps().now()));
		}
	);

	app.post(
		"/:id/report",
		describe({
			errors: [
				{ code: "ALREADY_REPORTED", status: 409 },
				{ code: "OWN_CONTENT", status: 400 },
			],
			response: reportSchema,
			status: 201,
			summary: `Report someone else's ${name} to the moderators`,
		}),
		requireUser,
		reportLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", reportInputSchema),
		async (c) => {
			assertNotBanned(c);
			const report = await reportPost(
				kind,
				c.req.valid("param").id,
				actorOf(c),
				c.req.valid("json")
			);
			return c.json(report, 201);
		}
	);

	app.get(
		"/:id/comments",
		describe({
			response: commentPageSchema,
			summary: `The comments under one ${name}, oldest first`,
		}),
		readLimit,
		validate("param", idParam),
		validate("query", commentListSchema),
		async (c) =>
			c.json(
				await listComments(
					kind,
					c.req.valid("param").id,
					viewerOf(c),
					c.req.valid("query")
				)
			)
	);

	app.post(
		"/:id/comments",
		describe({
			errors: [
				{ code: "OFFER_NOT_ALLOWED", status: 400 },
				{ code: "STEAM_ACCOUNT_REQUIRED", status: 403 },
				{ code: "COMMENT_LIMIT", status: 409 },
				{ code: "POST_CLOSED", status: 409 },
				{ code: "POST_HIDDEN", status: 409 },
			],
			response: tradeCommentSchema,
			status: 201,
			summary: `Comment on a live ${name} (plain text, keys and metal only)`,
		}),
		requireUser,
		commentLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", commentInputSchema),
		async (c) => {
			assertNotBanned(c);
			const comment = await addComment(
				kind,
				c.req.valid("param").id,
				steamActorOf(c),
				c.req.valid("json"),
				tradingDeps().now()
			);
			return c.json(comment, 201);
		}
	);

	app.put(
		"/:id/bookmark",
		describe({
			errors: [{ code: "BOOKMARK_LIMIT", status: 409 }],
			response: bookmarkStateSchema,
			summary: `Set or clear the caller's bookmark on a ${name}`,
		}),
		requireUser,
		bookmarkLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", bookmarkInputSchema),
		async (c) =>
			c.json(
				await setBookmark(
					kind,
					c.req.valid("param").id,
					actorOf(c),
					c.req.valid("json").bookmarked,
					tradingDeps().now()
				)
			)
	);
}
