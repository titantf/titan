// Reward tickets, the player's own (mounted at /api/commerce by ../commerce.ts):
//
//   GET  /tickets                    balance, totals, Titan+ price
//   GET  /tickets/entries?cursor     the ticket ledger, newest first
//   POST /tickets/redeem {cost,days} spend tickets for Titan+ time
//
// Tickets are earned through staff approvals only and are spent only on
// Titan+ (services/reward-tickets).
import {
	rewardTicketEntriesResponse,
	rewardTicketRedeemInputSchema,
	rewardTicketRedeemResponse,
	rewardTicketSummarySchema,
} from "@hype/contracts/reward-tickets";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	listTicketEntries,
	redeemTicketsForPlus,
	ticketSummary,
} from "../../services/reward-tickets/wallet";

export const ticketRoutes = new Hono<AppEnv>()
	.get(
		"/tickets",
		describe({
			response: rewardTicketSummarySchema,
			summary: "Your reward ticket balance and the Titan+ price",
		}),
		requireUser,
		async (c) => c.json(await ticketSummary(currentUser(c).id))
	)
	.get(
		"/tickets/entries",
		describe({
			errors: [{ code: "INVALID_CURSOR", status: 400 }],
			response: rewardTicketEntriesResponse,
			summary: "Your reward ticket history, newest first",
		}),
		requireUser,
		validate("query", cursorQuerySchema),
		async (c) =>
			c.json(await listTicketEntries(currentUser(c).id, c.req.valid("query")))
	)
	.post(
		"/tickets/redeem",
		describe({
			errors: [
				{ code: "INSUFFICIENT_TICKETS", status: 409 },
				{ code: "PRICE_CHANGED", status: 409 },
			],
			response: rewardTicketRedeemResponse,
			summary: "Redeem reward tickets for Titan+ time",
		}),
		requireUser,
		rateLimit({ key: "commerce.tickets.redeem", max: 10, windowMs: 60_000 }),
		idempotent(),
		validate("json", rewardTicketRedeemInputSchema),
		async (c) =>
			c.json(await redeemTicketsForPlus(currentUser(c).id, c.req.valid("json")))
	);
