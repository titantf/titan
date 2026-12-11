// Staff side of player contracts, mounted at /api/player-contracts/admin.
// Moderators and above; every action goes through logStaffAction.
//
//   GET  /queue?tab=pending|live|reported|ended   the review queue
//   POST /:id/approve   { reason }   pending -> live
//   POST /:id/reject    { reason }   pending -> rejected, full refund
//   POST /:id/takedown  { reason }   live -> taken down, unpaid escrow refunded
import { staffReasonSchema } from "@hype/contracts/admin";
import {
	playerContractActionResultSchema,
	playerContractIdParamSchema,
	playerContractQueueQuerySchema,
	playerContractQueueSchema,
} from "@hype/contracts/player-contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import { rateLimit, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import { PLAYER_CONTRACT_ERRORS as E } from "../../services/player-contracts/errors";
import { playerContractQueue } from "../../services/player-contracts/queue";
import {
	approveContract,
	rejectContract,
	takeDownContract,
} from "../../services/player-contracts/review";

const TAGS = ["player-contracts"];

const actionLimit = rateLimit({
	key: "player-contracts.staff",
	max: 120,
	windowMs: 60 * 1000,
});

const action = (summary: string) =>
	describe({
		errors: [E.notFound, E.wrongState],
		response: playerContractActionResultSchema,
		summary,
		tags: TAGS,
	});

export const playerContractAdminRoutes = new Hono<AppEnv>()
	.use(requireRole("mod"))
	.get(
		"/queue",
		describe({
			response: playerContractQueueSchema,
			summary: "Staff queue of player jobs (pending, live, reported, ended)",
			tags: TAGS,
		}),
		validate("query", playerContractQueueQuerySchema),
		async (c) => {
			const { page, tab } = c.req.valid("query");
			return c.json(await playerContractQueue(tab, page));
		}
	)
	.post(
		"/:id/approve",
		action("Approve a pending player job (it goes live)"),
		actionLimit,
		idempotent(),
		validate("param", playerContractIdParamSchema),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json(
				await approveContract(
					c.req.valid("param").id,
					staffActorOf(c),
					c.req.valid("json").reason
				)
			)
	)
	.post(
		"/:id/reject",
		action("Reject a pending player job (full refund, fee included)"),
		actionLimit,
		idempotent(),
		validate("param", playerContractIdParamSchema),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json(
				await rejectContract(
					c.req.valid("param").id,
					staffActorOf(c),
					c.req.valid("json").reason
				)
			)
	)
	.post(
		"/:id/takedown",
		action("Take down a live player job (unpaid escrow refunded, fee kept)"),
		actionLimit,
		idempotent(),
		validate("param", playerContractIdParamSchema),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json(
				await takeDownContract(
					c.req.valid("param").id,
					staffActorOf(c),
					c.req.valid("json").reason
				)
			)
	);
