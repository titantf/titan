// Card designer review on a support ticket (mod+, #897), mounted at
// /api/support/admin next to ./admin.ts:
//
//   GET  /tickets/:number/card-designer         accepted or pending
//   POST /tickets/:number/card-designer/accept  give the Card Designer title
//                                               and post the brief as the reply
//
// Accepting is keyed on the application, so accepting twice never grants
// twice (services/support/submissions/card-designer-review.ts).
import { cardDesignerReviewSchema } from "@hype/contracts/card-designers";
import { Hono } from "hono";

import { type AppEnv, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	acceptCardDesigner,
	getCardDesignerReview,
} from "../../services/support/submissions/card-designer-review";
import { actorOf, numberParam } from "./shared";

export const cardDesignerReviewRoutes = new Hono<AppEnv>()
	.get(
		"/tickets/:number/card-designer",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: cardDesignerReviewSchema,
			summary: "Card designer application behind a ticket (staff review)",
		}),
		requireRole("mod"),
		validate("param", numberParam),
		async (c) =>
			c.json(await getCardDesignerReview(c.req.valid("param").number))
	)
	.post(
		"/tickets/:number/card-designer/accept",
		describe({
			errors: [
				{ code: "ALREADY_ACCEPTED", status: 409 },
				{ code: "ALREADY_DECIDED", status: 409 },
				{ code: "FORBIDDEN", status: 403 },
				{ code: "NOT_FOUND", status: 404 },
			],
			response: cardDesignerReviewSchema,
			summary: "Accept a card designer (gives the title, sends the brief)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", numberParam),
		async (c) =>
			c.json(await acceptCardDesigner(c.req.valid("param").number, actorOf(c)))
	);
