// Report review on a support ticket (mod+), mounted at /api/support/admin
// next to ./admin.ts:
//
//   GET  /tickets/:number/report-review           approval state, tickets
//   POST /tickets/:number/report/approve          credit the reporter tickets
//   POST /tickets/:number/report/reverse {reason} take them back
//
// Approving is keyed on the ticket number, so approving twice never grants
// twice (services/support/submissions/report-review.ts).
import { staffReasonSchema } from "@hype/contracts/admin";
import {
	reportReviewResultSchema,
	reportReviewSchema,
} from "@hype/contracts/reward-tickets";
import { Hono } from "hono";

import { type AppEnv, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	approveReport,
	getReportReview,
	reverseReport,
} from "../../services/support/submissions/report-review";
import { actorOf, numberParam } from "./shared";

export const reportReviewRoutes = new Hono<AppEnv>()
	.get(
		"/tickets/:number/report-review",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: reportReviewSchema,
			summary: "Report approval state behind a ticket (staff review)",
		}),
		requireRole("mod"),
		validate("param", numberParam),
		async (c) =>
			c.json(await getReportReview(c.req.valid("param").number, actorOf(c)))
	)
	.post(
		"/tickets/:number/report/approve",
		describe({
			errors: [
				{ code: "ALREADY_APPROVED", status: 409 },
				{ code: "FORBIDDEN", status: 403 },
				{ code: "NOT_A_REPORT", status: 409 },
				{ code: "NOT_FOUND", status: 404 },
			],
			response: reportReviewResultSchema,
			summary: "Approve a report (credits the reporter reward tickets)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", numberParam),
		async (c) =>
			c.json(await approveReport(c.req.valid("param").number, actorOf(c)))
	)
	.post(
		"/tickets/:number/report/reverse",
		describe({
			errors: [
				{ code: "NOT_APPROVED", status: 409 },
				{ code: "NOT_FOUND", status: 404 },
			],
			response: reportReviewResultSchema,
			summary: "Reverse a report approval (takes the reward tickets back)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", numberParam),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json(
				await reverseReport(
					c.req.valid("param").number,
					actorOf(c),
					c.req.valid("json").reason
				)
			)
	);
