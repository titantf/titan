// /api/support/admin/tickets bulk tools (#785), mounted beside ./admin.ts:
//
//   GET  /tickets/assignees  staff a ticket can be assigned to (mod+)
//   POST /tickets/bulk       one action on many tickets (mod+; delete: admin+,
//                            checked per ticket by the service)
import {
	TICKET_BULK_ACTIONS,
	TICKET_BULK_MAX,
	TICKET_BULK_STATUSES,
	TICKET_PRIORITIES,
	TICKET_TAG_MAX_LENGTH,
	type TicketBulkInput,
} from "@hype/contracts/support-bulk";
import {
	TICKET_GROUP_IDS,
	TICKET_QUEUES,
	TICKET_STATUS_FILTERS,
} from "@hype/contracts/support-queues";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	objectId,
	rateLimit,
	requireRole,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { confirmQuiet } from "../../lib/staff-gate";
import { bulkTickets, listAssignees } from "../../services/support/ticket-bulk";
import { actorOf } from "./shared";

const target = {
	filter: z
		.object({
			category: z.string().trim().min(1).max(100).optional(),
			group: z.enum(TICKET_GROUP_IDS).optional(),
			q: z.string().max(100).optional(),
			queue: z.enum(TICKET_QUEUES).optional(),
			status: z.enum([...TICKET_STATUS_FILTERS, "open"]).optional(),
			user: objectId.optional(),
		})
		.optional()
		.describe("Every ticket the staff list filter matches"),
	listedAt: z.iso
		.datetime()
		.optional()
		.describe(
			"With a filter: when the list was loaded. Close, delete and the status waiting skip a ticket the player opened or answered after it"
		),
	numbers: z
		.array(z.number().int().positive())
		.min(1)
		.max(TICKET_BULK_MAX)
		.optional()
		.describe("Ticket numbers"),
	shown: z
		.record(z.string(), z.iso.datetime())
		.optional()
		.describe(
			"By ticket number: its last reply (or creation) on the list. Close, delete and the status waiting skip a ticket with a newer answer of the player"
		),
};

const ACTION_ONLY = TICKET_BULK_ACTIONS.filter(
	(a): a is "close" | "reopen" | "delete" =>
		a === "close" || a === "reopen" || a === "delete"
);

export const ticketBulkBody = z
	.discriminatedUnion("action", [
		z.object({ action: z.enum(ACTION_ONLY), ...target }),
		z.object({
			action: z.literal("assign"),
			assigneeId: objectId.nullable().describe("null: nobody"),
			...target,
		}),
		z.object({
			action: z.literal("priority"),
			priority: z.enum(TICKET_PRIORITIES),
			...target,
		}),
		z.object({
			action: z.literal("status"),
			status: z.enum(TICKET_BULK_STATUSES),
			...target,
		}),
		z.object({
			action: z.literal("tag"),
			tag: z.string().trim().min(1).max(TICKET_TAG_MAX_LENGTH),
			...target,
		}),
	])
	.refine((b) => (b.numbers === undefined) !== (b.filter === undefined), {
		message: "Send either numbers or filter.",
	});

const bulkResultSchema = z.object({
	changed: z.array(z.number().int()),
	skipped: z.array(z.object({ number: z.number().int(), why: z.string() })),
});

const assigneeSchema = z.object({
	avatar: z.string(),
	id: z.string(),
	name: z.string(),
	role: z.string(),
});

export const ticketBulkRoutes = new Hono<AppEnv>()
	.get(
		"/tickets/assignees",
		describe({
			response: z.object({ items: z.array(assigneeSchema) }),
			summary: "Staff members a ticket can be assigned to",
		}),
		requireRole("mod"),
		async (c) => c.json({ items: await listAssignees() })
	)
	.post(
		"/tickets/bulk",
		describe({
			errors: [
				{ code: "BULK_SIZE", status: 400 },
				{ code: "ASSIGNEE_NOT_STAFF", status: 400 },
				{ code: "TAG_INVALID", status: 400 },
			],
			response: bulkResultSchema,
			summary: "One staff action on many tickets (each checked and logged)",
		}),
		requireRole("mod"),
		rateLimit({ key: "support.staff.bulk", max: 20, windowMs: 60_000 }),
		idempotent(),
		validate("json", ticketBulkBody),
		async (c) => {
			const input = c.req.valid("json") as TicketBulkInput;
			if (input.action === "delete") {
				confirmQuiet(c);
			}
			return c.json(await bulkTickets(actorOf(c), input));
		}
	);
