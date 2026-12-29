// /api/support/reports, /sponsorships
import { creatorHandleSchema } from "@hype/contracts/creator";
import {
	CONTENT_REPORT_TYPES,
	REPORT_REASON_MAX,
} from "@hype/contracts/support";
import { steamId64Schema } from "@hype/contracts/tf2-shared/ids";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, rateLimit, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { successLimit } from "../../lib/success-limit";
import { MAX_TEXT } from "../../services/support/constants";
import {
	listMyReports,
	listMySponsorships,
	submitBugReport,
	submitContentReport,
	submitPlayerReport,
	submitYoutubeSponsorship,
} from "../../services/support/submissions";
import { actorOf, line, text } from "./shared";

const reportLimit = rateLimit({
	key: "support.report",
	max: 5,
	windowMs: 10 * 60_000,
});

const contentLimit = rateLimit({
	key: "support.report.content",
	max: 10,
	windowMs: 10 * 60_000,
});

export const contentReportBody = z.object({
	reason: text(REPORT_REASON_MAX),
	targetId: z
		.string()
		.trim()
		.regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id"),
	type: z.enum(CONTENT_REPORT_TYPES),
});

export const reportRoutes = new Hono<AppEnv>()
	.use(requireUser)
	/** GET /reports?cursor&limit — "My Reports" with ticket status → { items, nextCursor }. */
	.get("/", validate("query", cursorQuerySchema), async (c) =>
		c.json(await listMyReports(actorOf(c).userId, c.req.valid("query")))
	)
	/**
	 * POST /reports/player { nickname, identity, evidence, description, steamId? }
	 * With `steamId` (the form opened from a player, #2061) the report is about
	 * that account: its name comes from the server, and never your own.
	 */
	.post(
		"/player",
		describe({ status: 201 }),
		reportLimit,
		idempotent(),
		validate(
			"json",
			z.object({
				description: text(MAX_TEXT),
				evidence: line(2000),
				identity: text(MAX_TEXT),
				nickname: line(100),
				steamId: steamId64Schema.optional(),
			})
		),
		async (c) =>
			c.json(await submitPlayerReport(actorOf(c), c.req.valid("json")), 201)
	)
	/** POST /reports/bug { evidence, description } */
	.post(
		"/bug",
		describe({ status: 201 }),
		reportLimit,
		idempotent(),
		validate(
			"json",
			z.object({ description: text(MAX_TEXT), evidence: line(2000) })
		),
		async (c) =>
			c.json(await submitBugReport(actorOf(c), c.req.valid("json")), 201)
	)
	/**
	 * POST /reports { type: post|comment|forum_thread|gallery_picture|…, targetId, reason }
	 * (legacy report_post / report_comment / report_forum_comment / report_thread).
	 * The target must exist; one open report per user and target. `/reports/content` is an alias.
	 */
	.post(
		"/",
		describe({ status: 201, summary: "Report a post, comment or thread" }),
		contentLimit,
		idempotent(),
		validate("json", contentReportBody),
		async (c) =>
			c.json(await submitContentReport(actorOf(c), c.req.valid("json")), 201)
	)
	.post(
		"/content",
		describe({ status: 201 }),
		contentLimit,
		idempotent(),
		validate("json", contentReportBody),
		async (c) =>
			c.json(await submitContentReport(actorOf(c), c.req.valid("json")), 201)
	);

// Staff applications and the candidate board: ./applications.ts.

export const sponsorshipRoutes = new Hono<AppEnv>()
	.use(requireUser)
	/** GET /sponsorships?cursor&limit — "My Sponsorships" → { items, nextCursor }. */
	.get("/", validate("query", cursorQuerySchema), async (c) =>
		c.json(await listMySponsorships(actorOf(c).userId, c.req.valid("query")))
	)
	/** POST /sponsorships/youtube { link, youtubeHandle, description } */
	.post(
		"/youtube",
		describe({ status: 201 }),
		successLimit({ key: "support.sponsorship", max: 5, windowMs: 60 * 60_000 }),
		idempotent(),
		validate(
			"json",
			z.object({
				description: text(MAX_TEXT),
				link: line(300),
				youtubeHandle: creatorHandleSchema,
			})
		),
		async (c) =>
			c.json(
				await submitYoutubeSponsorship(actorOf(c), c.req.valid("json")),
				201
			)
	);
