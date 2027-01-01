// /api/support/tickets — the signed-in user's own tickets and every other
// request they sent (#1629).

import { pageQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import {
	type AppEnv,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { listSearchQ } from "../../lib/list-search-query";
import { describe } from "../../lib/route-meta";
import { TICKET_CATEGORIES } from "../../services/support/categories";
import { MAX_TEXT } from "../../services/support/constants";
import { readTicketFile } from "../../services/support/ticket-attachments";
import { listUserTickets } from "../../services/support/ticket-list";
import { readTicketNotices } from "../../services/support/ticket-notices";
import {
	closeTicket,
	createUserTicket,
	getTicketThread,
	replyToTicket,
} from "../../services/support/tickets";
import { publishTopic, withdrawTopic } from "../../services/support/topics";
import { actorOf, line, numberParam, text } from "./shared";
import { topicPublishBody, topicStateSchema } from "./topics";

export const ticketBody = z.object({
	category: z.enum(TICKET_CATEGORIES as [string, ...string[]]),
	message: text(MAX_TEXT),
	/** Open it as a public topic (#166); left out, the ticket is private. */
	public: z.boolean().optional(),
	subject: line(150),
});

export const replyBody = z.object({ message: text(MAX_TEXT) });

export const ticketRoutes = new Hono<AppEnv>()
	.use(requireUser)
	/**
	 * GET /tickets?status=open|closed&q&page&limit: own tickets, reports,
	 * applications, requests, orders and ban appeals (status DESC, id DESC);
	 * `kind` says which; `q` keeps those whose subject, category or number holds
	 * every word.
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
			c.json(
				await listUserTickets(actorOf(c).userId, c.req.valid("query"), {
					appeals: true,
				})
			)
	)
	/**
	 * POST /tickets { category, subject, message, public? } → { number }.
	 * `public` true opens it as a public topic; 400 for a category that is
	 * always private.
	 */
	.post(
		"/",
		describe({
			errors: [{ code: "TOPIC_CATEGORY", status: 400 }],
			status: 201,
		}),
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
	/**
	 * GET /tickets/:number/attachments/:id: a file sent with the ticket, for
	 * its owner and staff (404 for anyone else). Pictures open in the page, the
	 * rest downloads. The API's policy (default-src 'none', nosniff) keeps
	 * anything in it from running on this site.
	 */
	.get(
		"/:number/attachments/:id",
		describe({
			contentType: "application/octet-stream",
			errors: [{ code: "NOT_FOUND", status: 404 }],
			summary: "A file sent with a ticket (its owner and staff)",
		}),
		rateLimit({ key: "support.ticket.file", max: 120, windowMs: 60_000 }),
		validate("param", numberParam.extend({ id: objectId })),
		async (c) => {
			const { id, number } = c.req.valid("param");
			const file = await readTicketFile(number, id, actorOf(c));
			const inline = file.contentType.startsWith("image/");
			c.header("Content-Type", file.contentType);
			c.header(
				"Content-Disposition",
				`${inline ? "inline" : "attachment"}; filename="${file.name}"`
			);
			c.header("Cache-Control", "private, max-age=3600");
			return c.body(file.bytes, 200);
		}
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
	/**
	 * POST /tickets/:number/read { at }: the player has the ticket open as it
	 * was at `at`, so their notices about it up to then are read.
	 */
	.post(
		"/:number/read",
		describe({
			response: z.object({ ok: z.literal(true) }),
			summary: "Mark your notifications about a ticket read",
		}),
		rateLimit({ key: "support.ticket.read", max: 60, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("param", numberParam),
		validate("json", z.object({ at: z.iso.datetime() })),
		async (c) => {
			await readTicketNotices(
				actorOf(c).userId,
				c.req.valid("param").number,
				new Date(c.req.valid("json").at)
			);
			return c.json({ ok: true } as const);
		}
	)
	/** POST /tickets/:number/close */
	.post(
		"/:number/close",
		idempotent(),
		validate("param", numberParam),
		async (c) =>
			c.json(await closeTicket(c.req.valid("param").number, actorOf(c)))
	)
	/**
	 * PUT /tickets/:number/topic { replyIds }: the ticket's own text and exactly
	 * these replies are public from now on (owner only). DELETE takes it back.
	 */
	.put(
		"/:number/topic",
		describe({
			errors: [
				{ code: "TOPIC_CATEGORY", status: 400 },
				{ code: "TOPIC_REPLY", status: 400 },
				{ code: "NOT_FOUND", status: 404 },
				{ code: "TOPIC_STAFF_PRIVATE", status: 409 },
			],
			response: topicStateSchema,
			summary:
				"Make your support ticket a public topic, or change which replies it shows",
		}),
		rateLimit({ key: "support.topic", max: 30, windowMs: 10 * 60_000 }),
		idempotent(),
		validate("param", numberParam),
		validate("json", topicPublishBody),
		async (c) =>
			c.json(
				await publishTopic(
					c.req.valid("param").number,
					actorOf(c),
					c.req.valid("json").replyIds
				)
			)
	)
	.delete(
		"/:number/topic",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: topicStateSchema,
			summary: "Make your public support topic private again",
		}),
		rateLimit({
			key: "support.topic.withdraw",
			max: 30,
			windowMs: 10 * 60_000,
		}),
		idempotent(),
		validate("param", numberParam),
		async (c) =>
			c.json(await withdrawTopic(c.req.valid("param").number, actorOf(c)))
	);
