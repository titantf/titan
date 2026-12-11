// The moderators' side of the Outpost (hype role mod and up, as the other
// staff queues; every change is written to the staff log by requireRole and
// limited per moderator account). Mounted at /api/tf2/trading/moderation.
//
//   GET  /reports                  the report queue, open reports by default
//   PUT  /posts/:id/visibility     hide or restore a listing or an order
//   PUT  /comments/:id/visibility  hide or restore a comment
//   POST /comments/:id/delete      delete a comment for good, with a reason

import {
	deleteResultSchema,
	moderatorDeleteInputSchema,
	reportPageSchema,
	reportQuerySchema,
	visibilityInputSchema,
	visibilityResultSchema,
} from "@hype/contracts/tf2-trading/moderation";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import { requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { tradingDeps } from "../../services/tf2/trading/live-deps";
import {
	moderatorDeleteComment,
	setCommentVisibility,
	setPostVisibility,
} from "../../services/tf2/trading/moderation/decision-service";
import { listReports } from "../../services/tf2/trading/moderation/report-service";
import { actorOf, idParam, moderationLimit, readLimit } from "./shared";

export const moderationRoutes = new Hono<AppEnv>()
	// SECURITY PASS: moderators only; the services check the role again
	.use(requireRole("mod"))
	.get(
		"/reports",
		describe({
			response: reportPageSchema,
			summary: "Staff: reports on trades and comments, newest first",
		}),
		readLimit,
		validate("query", reportQuerySchema),
		async (c) => c.json(await listReports(c.req.valid("query")))
	)
	.put(
		"/posts/:id/visibility",
		describe({
			response: visibilityResultSchema,
			summary:
				"Staff: hide or restore a listing or an order; its open reports are resolved",
		}),
		moderationLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", visibilityInputSchema),
		async (c) =>
			c.json(
				await setPostVisibility(
					c.req.valid("param").id,
					actorOf(c),
					c.req.valid("json"),
					tradingDeps().now()
				)
			)
	)
	.put(
		"/comments/:id/visibility",
		describe({
			response: visibilityResultSchema,
			summary:
				"Staff: hide or restore a comment; its open reports are resolved",
		}),
		moderationLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", visibilityInputSchema),
		async (c) =>
			c.json(
				await setCommentVisibility(
					c.req.valid("param").id,
					actorOf(c),
					c.req.valid("json"),
					tradingDeps().now()
				)
			)
	)
	.post(
		"/comments/:id/delete",
		describe({
			response: deleteResultSchema,
			summary:
				"Staff: delete a comment for good with a reason; its open reports are resolved",
		}),
		moderationLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", moderatorDeleteInputSchema),
		async (c) =>
			c.json(
				await moderatorDeleteComment(
					c.req.valid("param").id,
					actorOf(c),
					c.req.valid("json"),
					tradingDeps().now()
				)
			)
	);
