// Admin console: what is waiting for staff.
//
//   GET /queues   mod   counts of the review queues (sidebar + home page);
//                       `banReviews` and `workshopReviews` count the viewer's
//                       own outstanding votes
import type { StaffQueues } from "@hype/contracts/staff-queues";
import { PlayerReportModel, SupportTicketModel, TICKET_STATUS } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, currentUser, requireRole } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { countWaitingAppeals } from "../../services/admin/ban-appeals";
import { countMyOpenReviews } from "../../services/admin/ban-review-views";
import { countOpenTradeBanAppeals } from "../../services/admin/trade-ban-views";
import { countPassedSuggestions } from "../../services/balance/suggestion-decisions";
import { countWaitingEmotes } from "../../services/chat/emote-approval";
import { countWaitingEvents } from "../../services/events/series-review";
import { countPendingSubmissions } from "../../services/gallery/submissions-admin";
import { countWaitingMapRequests } from "../../services/servers/map-request-thread";
import { countWaitingMissions } from "../../services/servers/mission-submissions/admin";
import { countWaitingWriterPosts } from "../../services/social/blog-drafts-review";
import { MOVED_CATEGORIES } from "../../services/support/cases";
import { SECTION_CATEGORIES } from "../../services/support/categories";
import { countSectionWaiting } from "../../services/support/section-lists";
import { countPendingVotes } from "../../services/workshop/vote-queue";
import { countMyWorkshopReviews } from "../../services/workshop-reviews/views";

const queuesSchema = z.object({
	balanceSuggestions: z.number().int(),
	banAppeals: z.number().int(),
	banReviews: z.number().int(),
	communityVotes: z.number().int(),
	emotes: z.number().int(),
	events: z.number().int(),
	gallerySubmissions: z.number().int().nullable(),
	mapRequests: z.number().int(),
	missionSubmissions: z.number().int(),
	reports: z.number().int(),
	serverOrders: z.number().int(),
	tickets: z.number().int(),
	titaniumRequests: z.number().int(),
	tradeBanAppeals: z.number().int(),
	workshopReviews: z.number().int(),
	writerPosts: z.number().int(),
});

/** Open, or the player answered. */
const NEEDS_REPLY = [TICKET_STATUS.open, TICKET_STATUS.userReply];

/**
 * Counts only: every staff role may see how much is waiting in each queue.
 * Ban and Workshop reviews count the votes waiting for `viewerId`'s vote.
 */
export async function countStaffQueues(viewerId: string): Promise<StaffQueues> {
	const [
		balanceSuggestions,
		banAppeals,
		banReviews,
		communityVotes,
		emotes,
		events,
		gallerySubmissions,
		mapRequests,
		missionSubmissions,
		reports,
		serverOrders,
		tickets,
		titaniumRequests,
		tradeBanAppeals,
		workshopReviews,
		writerPosts,
	] = await Promise.all([
		countPassedSuggestions(),
		countWaitingAppeals(),
		countMyOpenReviews(viewerId),
		countPendingVotes(),
		countWaitingEmotes(),
		countWaitingEvents(),
		countPendingSubmissions(),
		countWaitingMapRequests(),
		countWaitingMissions(),
		PlayerReportModel.countDocuments({ status: { $in: NEEDS_REPLY } }),
		countSectionWaiting("order"),
		SupportTicketModel.countDocuments({
			// Records with their own section are no tickets to answer (#1363, #1629).
			category: { $nin: [...SECTION_CATEGORIES, ...MOVED_CATEGORIES] },
			status: { $in: NEEDS_REPLY },
		}),
		countSectionWaiting("titanium"),
		countOpenTradeBanAppeals(),
		countMyWorkshopReviews(viewerId),
		countWaitingWriterPosts(),
	]);
	return {
		balanceSuggestions,
		banAppeals,
		banReviews,
		communityVotes,
		emotes,
		events,
		gallerySubmissions,
		mapRequests,
		missionSubmissions,
		reports,
		serverOrders,
		tickets,
		titaniumRequests,
		tradeBanAppeals,
		workshopReviews,
		writerPosts,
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
