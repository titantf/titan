// Admin console: what is waiting for staff.
//
//   GET /queues   mod   counts of the review queues (sidebar + home page);
//                       `banReviews` counts the viewer's own outstanding votes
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

import { type AppEnv, currentUser, requireRole } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { countMyOpenReviews } from "../../services/admin/ban-review-views";
import { countPendingSubmissions } from "../../services/gallery/submissions-admin";
import { countWaitingMissions } from "../../services/servers/mission-submissions/admin";
import { bugCategories } from "../../services/support/bug-reports";
import { SECTION_CATEGORIES } from "../../services/support/categories";

const queuesSchema = z.object({
	banReviews: z.number().int(),
	events: z.number().int(),
	gallerySubmissions: z.number().int().nullable(),
	helpArticles: z.number().int(),
	mapRequests: z.number().int(),
	missionSubmissions: z.number().int(),
	tickets: z.number().int(),
});

/**
 * Counts only: every staff role may see how much is waiting in each queue.
 * Ban reviews count the cases waiting for `viewerId`'s vote.
 */
export async function countStaffQueues(viewerId: string): Promise<StaffQueues> {
	const [
		banReviews,
		events,
		gallerySubmissions,
		helpArticles,
		mapRequests,
		missionSubmissions,
		tickets,
	] = await Promise.all([
		countMyOpenReviews(viewerId),
		EventModel.countDocuments({
			deleted: false,
			parentId: null,
			pending: true,
		}),
		countPendingSubmissions(),
		HelpArticleModel.countDocuments({ status: "pending" }),
		MapRequestModel.countDocuments({ status: "open" }),
		countWaitingMissions(),
		SupportTicketModel.countDocuments({
			// Records with their own section are no tickets to answer (#1363).
			category: { $nin: [...SECTION_CATEGORIES, ...bugCategories()] },
			status: { $in: [TICKET_STATUS.open, TICKET_STATUS.userReply] },
		}),
	]);
	return {
		banReviews,
		events,
		gallerySubmissions,
		helpArticles,
		mapRequests,
		missionSubmissions,
		tickets,
	};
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
		async (c) => c.json(await countStaffQueues(currentUser(c).id))
	);
