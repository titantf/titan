// A comment by its own id, under any post. Mounted at
// /api/tf2/trading/comments. Reading a thread and adding to it are on the
// post (post-routes.ts).
//
//   PATCH  /:id          rewrite the caller's own comment
//   DELETE /:id          delete the caller's own comment
//   POST   /:id/report   report someone else's comment

import {
	commentDeletedSchema,
	commentInputSchema,
	tradeCommentSchema,
} from "@hype/contracts/tf2-trading/comments";
import {
	reportInputSchema,
	reportSchema,
} from "@hype/contracts/tf2-trading/moderation";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import { requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	deleteComment,
	editComment,
} from "../../services/tf2/trading/comments/comment-service";
import { tradingDeps } from "../../services/tf2/trading/live-deps";
import { reportComment } from "../../services/tf2/trading/moderation/report-service";
import { assertNotBanned } from "../chat/context";
import { actorOf, idParam, reportLimit, writeLimit } from "./shared";

export const commentRoutes = new Hono<AppEnv>()
	.patch(
		"/:id",
		describe({
			errors: [
				{ code: "OFFER_NOT_ALLOWED", status: 400 },
				{ code: "COMMENT_LOCKED", status: 409 },
				{ code: "POST_CLOSED", status: 409 },
			],
			response: tradeCommentSchema,
			summary: "Rewrite the caller's own comment on a live post",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", commentInputSchema),
		async (c) => {
			assertNotBanned(c);
			return c.json(
				await editComment(
					c.req.valid("param").id,
					actorOf(c),
					c.req.valid("json"),
					tradingDeps().now()
				)
			);
		}
	)
	.delete(
		"/:id",
		describe({
			response: commentDeletedSchema,
			summary: "Delete the caller's own comment",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(
				await deleteComment(
					c.req.valid("param").id,
					actorOf(c),
					tradingDeps().now()
				)
			)
	)
	.post(
		"/:id/report",
		describe({
			errors: [
				{ code: "ALREADY_REPORTED", status: 409 },
				{ code: "OWN_CONTENT", status: 400 },
			],
			response: reportSchema,
			status: 201,
			summary: "Report someone else's comment to the moderators",
		}),
		requireUser,
		reportLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", reportInputSchema),
		async (c) => {
			assertNotBanned(c);
			const report = await reportComment(
				c.req.valid("param").id,
				actorOf(c),
				c.req.valid("json")
			);
			return c.json(report, 201);
		}
	);
