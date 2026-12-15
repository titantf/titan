// Staff votes on bans (services/admin/ban-reviews.ts). Mounted at /api/admin
// by ../admin.ts.
//
//   GET  /ban-reviews?status=open|closed   mod   cases (open: oldest first)
//   GET  /ban-reviews/settings             mod   share, minimum, review threshold
//   PUT  /ban-reviews/settings             root  change them (with a reason)
//   GET  /ban-reviews/:id                  mod   one case, every vote and reason
//   POST /ban-reviews/:id/vote             mod   uphold or lift, with a reason (returns the case)
//   POST /ban-reviews/:id/decide           root  decide without the vote (returns the case)
import {
	BAN_REVIEW_STATUSES,
	banReviewDecideInputSchema,
	banReviewDetailSchema,
	banReviewListResponse,
	banReviewSettingsInputSchema,
	banReviewSettingsResponse,
	banReviewVoteInputSchema,
} from "@hype/contracts/ban-reviews";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, rateLimit, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	getBanReviewSettingsView,
	saveBanReviewSettings,
} from "../../services/admin/ban-review-settings";
import {
	getBanReview,
	listBanReviews,
} from "../../services/admin/ban-review-views";
import {
	castBanReviewVote,
	decideBanReview,
} from "../../services/admin/ban-reviews";
import { actorOf, idParam } from "./shared";

const listQuery = z.object({
	status: z.enum(BAN_REVIEW_STATUSES).default("open"),
});

const voteLimit = rateLimit({
	key: "admin.ban-review.vote",
	max: 30,
	windowMs: 60_000,
});

const caseErrors = [
	{ code: "REVIEW_NOT_FOUND", status: 404 },
	{ code: "REVIEW_CLOSED", status: 409 },
] as const;

export const banReviewRoutes = new Hono<AppEnv>()
	.get(
		"/ban-reviews",
		describe({
			response: banReviewListResponse,
			summary: "Staff votes on bans: open cases or the latest decided ones",
		}),
		requireRole("mod"),
		validate("query", listQuery),
		async (c) =>
			c.json(await listBanReviews(actorOf(c).id, c.req.valid("query").status))
	)
	.get(
		"/ban-reviews/settings",
		describe({
			response: banReviewSettingsResponse,
			summary: "Share of staff and fewest votes a ban review needs",
		}),
		requireRole("mod"),
		async (c) => c.json(await getBanReviewSettingsView())
	)
	.put(
		"/ban-reviews/settings",
		describe({
			response: banReviewSettingsResponse,
			summary: "Change the ban review settings (root, logged)",
		}),
		requireRole("root"),
		idempotent(),
		validate("json", banReviewSettingsInputSchema),
		async (c) =>
			c.json(await saveBanReviewSettings(actorOf(c), c.req.valid("json")))
	)
	.get(
		"/ban-reviews/:id",
		describe({
			errors: [caseErrors[0]],
			response: banReviewDetailSchema,
			summary: "One ban review with every vote and its reason",
		}),
		requireRole("mod"),
		validate("param", idParam),
		async (c) =>
			c.json(await getBanReview(actorOf(c).id, c.req.valid("param").id))
	)
	.post(
		"/ban-reviews/:id/vote",
		describe({
			errors: [
				...caseErrors,
				{ code: "ALREADY_VOTED", status: 409 },
				{ code: "NOT_A_VOTER", status: 403 },
			],
			response: banReviewDetailSchema,
			summary: "Vote to uphold or lift a ban (once, with a reason)",
		}),
		requireRole("mod"),
		voteLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", banReviewVoteInputSchema),
		async (c) => {
			const actor = actorOf(c);
			const { id } = c.req.valid("param");
			await castBanReviewVote(actor, id, c.req.valid("json"));
			return c.json(await getBanReview(actor.id, id));
		}
	)
	.post(
		"/ban-reviews/:id/decide",
		describe({
			errors: [...caseErrors],
			response: banReviewDetailSchema,
			summary:
				"Decide a ban review without the vote (root, all staff are told)",
		}),
		requireRole("root"),
		idempotent(),
		validate("param", idParam),
		validate("json", banReviewDecideInputSchema),
		async (c) => {
			const actor = actorOf(c);
			const { id } = c.req.valid("param");
			await decideBanReview(actor, id, c.req.valid("json"));
			return c.json(await getBanReview(actor.id, id));
		}
	);
