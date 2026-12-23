// Sponsor lines (titantf/titan#99, #953) for staff. Mounted at /api/admin by
// ../admin.ts; players get theirs at /api/chat/sponsor and, in game, at
// /api/game/v1/players/:id/sponsor-line.
//
//   GET  /sponsor-lines              mod    every line, newest first
//   POST /sponsor-lines              mod    book one (waits for approval)
//   PUT  /sponsor-lines/:id          mod    change one (waits for approval again)
//   POST /sponsor-lines/:id/approve  admin  let it show between its dates
//   POST /sponsor-lines/:id/remove   mod    take it down for good, with a reason
import { staffReasonSchema } from "@hype/contracts/admin";
import {
	sponsorLineApprovalSchema,
	sponsorLineInputSchema,
	staffSponsorLineSchema,
	staffSponsorLinesSchema,
} from "@hype/contracts/sponsor-lines";
import { Hono } from "hono";

import { type AppEnv, rateLimit, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	approveSponsorLine,
	createSponsorLine,
	listSponsorLines,
	removeSponsorLine,
	updateSponsorLine,
} from "../../services/chat/sponsor-lines";
import { actorOf, idParam } from "./shared";

const writeLimit = rateLimit({
	key: "admin.sponsor-lines.write",
	max: 60,
	store: "memory",
	windowMs: 60_000,
});

const changeErrors = [
	{ code: "NOT_FOUND", status: 404 },
	{ code: "CONFLICT", status: 409 },
] as const;

export const sponsorLinesAdminRoutes = new Hono<AppEnv>()
	.get(
		"/sponsor-lines",
		describe({
			response: staffSponsorLinesSchema,
			summary: "Every sponsor line, newest first",
		}),
		requireRole("mod"),
		async (c) => c.json({ items: await listSponsorLines() })
	)
	.post(
		"/sponsor-lines",
		describe({
			response: staffSponsorLineSchema,
			status: 201,
			summary: "Book a sponsor line; it waits for approval",
		}),
		requireRole("mod"),
		writeLimit,
		idempotent(),
		validate("json", sponsorLineInputSchema),
		async (c) =>
			c.json(await createSponsorLine(actorOf(c), c.req.valid("json")), 201)
	)
	.put(
		"/sponsor-lines/:id",
		describe({
			errors: [...changeErrors],
			response: staffSponsorLineSchema,
			summary: "Change a sponsor line; it waits for approval again",
		}),
		requireRole("mod"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", sponsorLineInputSchema),
		async (c) =>
			c.json(
				await updateSponsorLine(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)
	.post(
		"/sponsor-lines/:id/approve",
		describe({
			errors: [...changeErrors],
			response: staffSponsorLineSchema,
			summary: "Approve a sponsor line; it shows between its dates",
		}),
		requireRole("admin"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", sponsorLineApprovalSchema),
		async (c) =>
			c.json(
				await approveSponsorLine(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").revision
				)
			)
	)
	.post(
		"/sponsor-lines/:id/remove",
		describe({
			errors: [...changeErrors],
			response: staffSponsorLineSchema,
			summary: "Take a sponsor line down for good",
		}),
		requireRole("mod"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json(
				await removeSponsorLine(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").reason
				)
			)
	);
