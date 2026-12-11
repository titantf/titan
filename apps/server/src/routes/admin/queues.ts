// Admin console: what is waiting for staff.
//
//   GET /queues   mod   counts of the review queues (sidebar + home page)
import type { StaffQueues } from "@hype/contracts/staff-queues";
import {
	EventModel,
	HelpArticleModel,
	MapRequestModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { requireRole } from "../../lib/http";
import { describe } from "../../lib/route-meta";

const queuesSchema = z.object({
	events: z.number().int(),
	helpArticles: z.number().int(),
	mapRequests: z.number().int(),
	tickets: z.number().int(),
});

/** Counts only: every staff role may see how much is waiting in each queue. */
export async function countStaffQueues(): Promise<StaffQueues> {
	const [events, helpArticles, mapRequests, tickets] = await Promise.all([
		EventModel.countDocuments({
			deleted: false,
			parentId: null,
			pending: true,
		}),
		HelpArticleModel.countDocuments({ status: "pending" }),
		MapRequestModel.countDocuments({ status: "open" }),
		SupportTicketModel.countDocuments({
			status: { $in: [TICKET_STATUS.open, TICKET_STATUS.userReply] },
		}),
	]);
	return { events, helpArticles, mapRequests, tickets };
}

export const queuesRoutes = new Hono<AppEnv>()
	/** GET /api/admin/queues: how much is waiting in each staff queue. */
	.get(
		"/queues",
		describe({
			response: queuesSchema,
			summary: "Counts of the staff review queues",
		}),
		requireRole("mod"),
		async (c) => c.json(await countStaffQueues())
	);
