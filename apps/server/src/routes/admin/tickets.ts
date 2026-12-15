// Reward tickets for staff (admin+). Mounted at /api/admin by ../admin.ts.
//
//   GET  /tickets/settings              tickets per approval, Titan+ price
//   PUT  /tickets/settings {…, reason}  change them (logged)
//   GET  /tickets/users/:id             a player's balance and totals
//   GET  /tickets/users/:id/entries     a player's ticket ledger
//   POST /tickets/users/:id/adjust      grant (+) or remove (-) with a reason
//
// Report approvals live with the support tickets (../support/admin.ts),
// workshop acceptances with the workshop (../workshop/submissions.ts).
import {
	rewardTicketAdjustInputSchema,
	rewardTicketAdjustResponse,
	rewardTicketEntriesResponse,
	rewardTicketSettingsInputSchema,
	rewardTicketSettingsResponse,
	rewardTicketSummarySchema,
} from "@hype/contracts/reward-tickets";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";

import { type AppEnv, rateLimit, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	getTicketSettingsView,
	saveTicketSettings,
} from "../../services/reward-tickets/settings";
import {
	adjustTickets,
	listTicketEntries,
	ticketSummary,
} from "../../services/reward-tickets/wallet";
import { actorOf, idParam } from "./shared";

const writeLimit = rateLimit({
	key: "admin.tickets",
	max: 30,
	store: "memory",
	windowMs: 60_000,
});

export const ticketAdminRoutes = new Hono<AppEnv>()
	.get(
		"/tickets/settings",
		describe({
			response: rewardTicketSettingsResponse,
			summary: "Reward ticket settings",
		}),
		requireRole("admin"),
		async (c) => c.json(await getTicketSettingsView())
	)
	.put(
		"/tickets/settings",
		describe({
			response: rewardTicketSettingsResponse,
			summary: "Change the reward ticket settings",
		}),
		requireRole("admin"),
		writeLimit,
		idempotent(),
		validate("json", rewardTicketSettingsInputSchema),
		async (c) =>
			c.json(await saveTicketSettings(actorOf(c), c.req.valid("json")))
	)
	.get(
		"/tickets/users/:id",
		describe({
			response: rewardTicketSummarySchema,
			summary: "A player's reward ticket balance",
		}),
		requireRole("admin"),
		validate("param", idParam),
		async (c) => c.json(await ticketSummary(c.req.valid("param").id))
	)
	.get(
		"/tickets/users/:id/entries",
		describe({
			errors: [{ code: "INVALID_CURSOR", status: 400 }],
			response: rewardTicketEntriesResponse,
			summary: "A player's reward ticket history, newest first",
		}),
		requireRole("admin"),
		validate("param", idParam),
		validate("query", cursorQuerySchema),
		async (c) =>
			c.json(
				await listTicketEntries(c.req.valid("param").id, c.req.valid("query"))
			)
	)
	.post(
		"/tickets/users/:id/adjust",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: rewardTicketAdjustResponse,
			summary: "Grant or remove a player's reward tickets",
		}),
		requireRole("admin"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", rewardTicketAdjustInputSchema),
		async (c) =>
			c.json(
				await adjustTickets(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	);
