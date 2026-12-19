// /api/support/admin — staff tooling: tickets (mod+), help review (mod+),
// help topics (admin+), sponsored invoices (root = legacy "master").

import { hasRole } from "@hype/auth";
import { staffReasonSchema } from "@hype/contracts/admin";
import {
	sponsorshipApproveSchema,
	sponsorshipReviewSchema,
} from "@hype/contracts/creator";
import { optionValues } from "@hype/contracts/list-options";
import {
	INVOICE_SORTS,
	SPONSORED_SERVER_SORTS,
} from "@hype/contracts/staff-list-options";
import {
	STARTUP_INVOICE_STATUSES,
	STARTUP_ORDER_STATUSES,
	STARTUP_TX_GATEWAYS,
} from "@hype/db";
import { pageQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../../env.server";
import {
	type AppEnv,
	forbidden,
	objectId,
	rateLimit,
	requireRole,
	safeEqual,
	unauthorized,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { listFilter, listSort } from "../../lib/list-options-query";
import { listSearchQ } from "../../lib/list-search-query";
import { describe, documentAuth } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import { MAX_TEXT, SITE_URL } from "../../services/support/constants";
import { setTicketIssueFiling } from "../../services/support/github-issues";
import {
	createCategory,
	deleteCategory,
	reviewQueue,
	updateCategory,
} from "../../services/support/help";
import {
	adminAdvanceBillingCycle,
	adminCreateInvoice,
	adminGetInvoice,
	adminGetServer,
	adminListInvoices,
	adminListOrders,
	adminNotifyPaid,
	adminSetNextPayment,
	adminUpdateInvoice,
	adminUpdateServer,
} from "../../services/support/startups";
import {
	approveSponsorship,
	getSponsorshipReview,
} from "../../services/support/submissions";
import { listQueueTickets } from "../../services/support/ticket-admin-list";
import {
	closeTicket,
	getTicketThread,
	replyToTicket,
	ticketsRss,
} from "../../services/support/tickets";
import { actorOf, line, numberParam, text } from "./shared";
import { ticketQueueQuery } from "./ticket-queue-query";

const categoryBody = z.object({
	description: z.string().trim().max(1000).optional(),
	name: line(100),
	priority: z.coerce.number().int().min(-1000).max(1000).optional(),
});

const dollars = z.coerce
	.number()
	.min(0)
	.max(100_000)
	.transform((v) => Math.round(v * 100));

const invoiceBody = z.object({
	description: line(200),
	itemId: line(64),
	/** ISO date-time; null/absent = unpaid (legacy tx_date 0). */
	paidAt: z.iso.datetime({ offset: true }).nullable().optional(),
	/** USD (e.g. 6.99) → stored as cents. */
	price: dollars,
	status: z.enum(STARTUP_INVOICE_STATUSES),
	txAmount: z.string().trim().max(200).optional(),
	txGateway: z.enum(STARTUP_TX_GATEWAYS).optional(),
	txId: z.string().trim().max(200).optional(),
});

function toPaidAt(value: string | null | undefined): Date | null | undefined {
	if (value === undefined) {
		return;
	}
	return value ? new Date(value) : null;
}

const BEARER = /^Bearer (.+)$/;

/** A bug ticket's public GitHub issue, as the staff ticket page shows it (#972). */
const ticketGithubSchema = z.object({
	duplicateOf: z.number().int().nullable(),
	enabled: z.boolean(),
	error: z.string().nullable(),
	issue: z.number().int().nullable(),
	skip: z.string().nullable(),
	url: z.string().nullable(),
});

const toInvoiceInput = (b: Partial<z.infer<typeof invoiceBody>>) => ({
	description: b.description,
	itemId: b.itemId,
	paidAt: toPaidAt(b.paidAt),
	priceCents: b.price,
	status: b.status,
	txAmount: b.txAmount,
	txGateway: b.txGateway,
	txId: b.txId,
});

export const supportAdminRoutes = new Hono<AppEnv>()
	/**
	 * GET /admin/tickets.rss — 10 latest tickets (mod session, or
	 * `Authorization: Bearer $SUPPORT_RSS_TOKEN` / `?token=` for RSS readers).
	 * The token is dedicated to this feed so a leak from a reader integration
	 * grants nothing else.
	 */
	.get(
		"/tickets.rss",
		describe({
			contentType: "application/rss+xml",
			summary: "10 latest tickets (RSS 2.0)",
		}),
		documentAuth({ role: "mod", schemes: ["session", "bearer"] }),
		validate(
			"query",
			z.object({
				token: z
					.string()
					.max(256)
					.optional()
					.describe("SUPPORT_RSS_TOKEN, for readers that cannot send headers"),
			})
		),
		async (c) => {
			const token =
				c.req.header("authorization")?.match(BEARER)?.[1] ??
				c.req.valid("query").token;
			const user = c.get("user");
			const allowed =
				(token &&
					ENV.SUPPORT_RSS_TOKEN &&
					safeEqual(token, ENV.SUPPORT_RSS_TOKEN)) ||
				(user && hasRole(user.role, "mod"));
			if (!allowed) {
				throw user ? forbidden() : unauthorized();
			}
			return c.body(await ticketsRss(SITE_URL), 200, {
				"cache-control": "no-store",
				"content-type": "application/rss+xml; charset=utf-8",
			});
		}
	)
	/* ------------------------------ tickets (mod) ------------------------------ */
	/**
	 * GET /admin/tickets?queue&status&group&category&map&q&sort&groupBy&page&limit
	 * — the Support or Maps queue with facet counts (AdminTicketList).
	 */
	.get(
		"/tickets",
		requireRole("mod"),
		validate("query", ticketQueueQuery),
		async (c) => c.json(await listQueueTickets(c.req.valid("query")))
	)
	.get(
		"/tickets/:number",
		requireRole("mod"),
		validate("param", numberParam),
		async (c) =>
			c.json(
				await getTicketThread(c.req.valid("param").number, actorOf(c), true)
			)
	)
	/** POST /admin/tickets/:number/replies { message, close? } — staff reply (status 2), optional close. */
	.post(
		"/tickets/:number/replies",
		describe({ status: 201 }),
		requireRole("mod"),
		rateLimit({ key: "support.staff.reply", max: 60, windowMs: 10 * 60_000 }),
		idempotent(),
		validate("param", numberParam),
		validate(
			"json",
			z.object({ close: z.boolean().optional(), message: text(MAX_TEXT) })
		),
		async (c) => {
			const { message, close } = c.req.valid("json");
			return c.json(
				await replyToTicket(c.req.valid("param").number, actorOf(c), message, {
					asStaff: true,
					close,
				}),
				201
			);
		}
	)
	.post(
		"/tickets/:number/close",
		requireRole("mod"),
		idempotent(),
		validate("param", numberParam),
		async (c) =>
			c.json(
				await closeTicket(c.req.valid("param").number, actorOf(c), {
					asStaff: true,
				})
			)
	)
	/**
	 * POST /admin/tickets/:number/github { file }: "File on GitHub" (true) or
	 * "Don't file" (false) for a bug ticket's public issue (#972).
	 */
	.post(
		"/tickets/:number/github",
		describe({
			response: ticketGithubSchema,
			summary: "File a bug ticket on GitHub, or not",
		}),
		requireRole("mod"),
		rateLimit({ key: "support.staff.github", max: 30, windowMs: 10 * 60_000 }),
		idempotent(),
		validate("param", numberParam),
		validate("json", z.object({ file: z.boolean() })),
		async (c) =>
			c.json(
				await setTicketIssueFiling(
					c.req.valid("param").number,
					c.req.valid("json").file
				)
			)
	)
	/** GET /admin/tickets/:number/sponsorship: the request behind a "Sponsorship Request" ticket. */
	.get(
		"/tickets/:number/sponsorship",
		describe({
			response: sponsorshipReviewSchema,
			summary: "Sponsorship request behind a ticket (staff review)",
		}),
		requireRole("mod"),
		validate("param", numberParam),
		async (c) => c.json(await getSponsorshipReview(c.req.valid("param").number))
	)
	/**
	 * POST /admin/tickets/:number/sponsorship/approve { youtube }: mark the
	 * request approved and set the requester's YouTuber creator tag (staff log).
	 */
	.post(
		"/tickets/:number/sponsorship/approve",
		describe({
			response: sponsorshipReviewSchema,
			summary: "Approve a sponsorship (sets the YouTuber tag)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", numberParam),
		validate("json", sponsorshipApproveSchema),
		async (c) =>
			c.json(
				await approveSponsorship(
					c.req.valid("param").number,
					actorOf(c),
					c.req.valid("json")
				)
			)
	)
	/* ---------------------------- help review (mod) ---------------------------- */
	/** GET /admin/help?userId= — pending + rejected (or one user's non-rejected). */
	.get(
		"/help",
		requireRole("mod"),
		validate("query", z.object({ userId: objectId.optional() })),
		async (c) => c.json(await reviewQueue(c.req.valid("query").userId))
	)
	/* -------------------------- help topics (admin) ---------------------------- */
	.post(
		"/help/categories",
		describe({ status: 201 }),
		requireRole("admin"),
		idempotent(),
		validate("json", categoryBody),
		async (c) => c.json(await createCategory(c.req.valid("json")), 201)
	)
	.patch(
		"/help/categories/:id",
		requireRole("admin"),
		idempotent(),
		validate("param", z.object({ id: objectId })),
		validate("json", categoryBody.partial()),
		async (c) =>
			c.json(await updateCategory(c.req.valid("param").id, c.req.valid("json")))
	)
	.delete(
		"/help/categories/:id",
		requireRole("admin"),
		idempotent(),
		validate("param", z.object({ id: objectId })),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json(
				await deleteCategory(c.req.valid("param").id, {
					actor: staffActorOf(c),
					reason: c.req.valid("json").reason,
				})
			)
	)
	/* ----------------------- sponsored servers (root) -------------------------- */
	/** GET /admin/startups/orders?status&q&sort&page: `q` matches number, server, sponsor. */
	.get(
		"/startups/orders",
		requireRole("root"),
		validate(
			"query",
			pageQuerySchema.extend({
				q: listSearchQ,
				sort: listSort(optionValues(SPONSORED_SERVER_SORTS), "newest"),
				status: listFilter(STARTUP_ORDER_STATUSES),
			})
		),
		async (c) => c.json(await adminListOrders(c.req.valid("query")))
	)
	/** GET /admin/startups/servers/:number — edit view (_edit_server.php). */
	.get(
		"/startups/servers/:number",
		requireRole("root"),
		validate("param", numberParam),
		async (c) => c.json(await adminGetServer(c.req.valid("param").number))
	)
	/** PATCH /admin/startups/servers/:number { region, gamemode, ip, customIp, hostname, slots, status } */
	.patch(
		"/startups/servers/:number",
		requireRole("root"),
		idempotent(),
		validate("param", numberParam),
		validate(
			"json",
			z.object({
				customIp: z.string().trim().max(200).optional(),
				gamemode: line(100).optional(),
				hostname: z.string().trim().max(100).optional(),
				ip: z.string().trim().max(100).optional(),
				region: line(100).optional(),
				slots: z.coerce.number().int().min(1).max(100).optional(),
				status: z.enum(STARTUP_ORDER_STATUSES).optional(),
			})
		),
		async (c) =>
			c.json(
				await adminUpdateServer(
					c.req.valid("param").number,
					actorOf(c),
					c.req.valid("json")
				)
			)
	)
	/** POST /admin/startups/servers/:number/billing { nextPaymentAt } | { advance: true, expected } */
	.post(
		"/startups/servers/:number/billing",
		requireRole("root"),
		idempotent(),
		validate("param", numberParam),
		validate(
			"json",
			z.union([
				z.object({ nextPaymentAt: z.iso.datetime({ offset: true }) }),
				z.object({
					advance: z.literal(true),
					expected: z.iso.datetime({ offset: true }),
					/** Why the cycle is advanced without a payment (audit log). */
					reason: staffReasonSchema.shape.reason,
				}),
			])
		),
		async (c) => {
			const body = c.req.valid("json");
			const n = c.req.valid("param").number;
			return c.json(
				"advance" in body
					? await adminAdvanceBillingCycle(
							n,
							actorOf(c),
							new Date(body.expected),
							body.reason
						)
					: await adminSetNextPayment(
							n,
							actorOf(c),
							new Date(body.nextPaymentAt)
						)
			);
		}
	)
	/** GET /admin/startups/invoices?status&q&sort&page: `q` matches number, bill, sponsor. */
	.get(
		"/startups/invoices",
		requireRole("root"),
		validate(
			"query",
			pageQuerySchema.extend({
				q: listSearchQ,
				sort: listSort(optionValues(INVOICE_SORTS), "newest"),
				status: listFilter(STARTUP_INVOICE_STATUSES),
			})
		),
		async (c) => c.json(await adminListInvoices(c.req.valid("query")))
	)
	/** POST /admin/startups/invoices { orderNumber, ...invoice } — issue + notify sponsor. */
	.post(
		"/startups/invoices",
		describe({ status: 201 }),
		requireRole("root"),
		idempotent(),
		validate(
			"json",
			invoiceBody.extend({
				orderNumber: z.coerce.number().int().positive(),
			})
		),
		async (c) => {
			const body = c.req.valid("json");
			return c.json(
				await adminCreateInvoice(body.orderNumber, actorOf(c), {
					...toInvoiceInput(body),
					description: body.description,
					itemId: body.itemId,
					priceCents: body.price,
					status: body.status,
				}),
				201
			);
		}
	)
	.get(
		"/startups/invoices/:number",
		requireRole("root"),
		validate("param", numberParam),
		async (c) => c.json(await adminGetInvoice(c.req.valid("param").number))
	)
	.patch(
		"/startups/invoices/:number",
		requireRole("root"),
		idempotent(),
		validate("param", numberParam),
		validate("json", invoiceBody.partial()),
		async (c) =>
			c.json(
				await adminUpdateInvoice(
					c.req.valid("param").number,
					actorOf(c),
					toInvoiceInput(c.req.valid("json"))
				)
			)
	)
	/** POST /admin/startups/invoices/:number/notify-paid — "payment received" notification. */
	.post(
		"/startups/invoices/:number/notify-paid",
		requireRole("root"),
		idempotent(),
		validate("param", numberParam),
		async (c) =>
			c.json(await adminNotifyPaid(c.req.valid("param").number, actorOf(c)))
	);
