// /api/support/tickets — the signed-in user's own tickets.

import { pageQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { rateLimit, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { listSearchQ } from "../../lib/list-search-query";
import { describe } from "../../lib/route-meta";
import { TICKET_CATEGORIES } from "../../services/support/categories";
import { MAX_TEXT } from "../../services/support/constants";
import { listUserTickets } from "../../services/support/ticket-list";
import {
	closeTicket,
	createUserTicket,
	getTicketThread,
	replyToTicket,
} from "../../services/support/tickets";
import { actorOf, line, numberParam, text } from "./shared";

export const ticketBody = z.object({
	category: z.enum(TICKET_CATEGORIES as [string, ...string[]]),
	message: text(MAX_TEXT),
	subject: line(150),
});

export const replyBody = z.object({ message: text(MAX_TEXT) });

export const ticketRoutes = new Hono<AppEnv>()
	.use(requireUser)
	/**
	 * GET /tickets?status=open|closed&q&page&limit: own tickets (status DESC,
	 * id DESC); `q` keeps those whose subject, category or number holds every word.
	 */
	.get(
		"/",
		validate(
			"query",
			pageQuerySchema.extend({
				q: listSearchQ,
				status: z.enum(["open", "closed"]).optional(),
			})
		),
		async (c) =>
			c.json(await listUserTickets(actorOf(c).userId, c.req.valid("query")))
	)
	/** POST /tickets { category, subject, message } → { number } */
	.post(
		"/",
		describe({ status: 201 }),
		rateLimit({ key: "support.ticket.create", max: 5, windowMs: 10 * 60_000 }),
		idempotent(),
		validate("json", ticketBody),
		async (c) =>
			c.json(await createUserTicket(actorOf(c), c.req.valid("json")), 201)
	)
	/** GET /tickets/:number — owner only (404 otherwise). */
	.get("/:number", validate("param", numberParam), async (c) =>
		c.json(await getTicketThread(c.req.valid("param").number, actorOf(c)))
	)
	/** POST /tickets/:number/replies { message } — reopens a closed ticket. */
	.post(
		"/:number/replies",
		describe({ status: 201 }),
		rateLimit({ key: "support.ticket.reply", max: 20, windowMs: 10 * 60_000 }),
		idempotent(),
		validate("param", numberParam),
		validate("json", replyBody),
		async (c) =>
			c.json(
				await replyToTicket(
					c.req.valid("param").number,
					actorOf(c),
					c.req.valid("json").message
				),
				201
			)
	)
	/** POST /tickets/:number/close */
	.post(
		"/:number/close",
		idempotent(),
		validate("param", numberParam),
		async (c) =>
			c.json(await closeTicket(c.req.valid("param").number, actorOf(c)))
	);
