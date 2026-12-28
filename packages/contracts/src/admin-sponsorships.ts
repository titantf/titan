// Creator sponsorships in the staff console (/admin/sponsorships, #1363): the
// YouTube sponsorship requests (`SponsorshipRequest`, the "Sponsorship
// Request" tickets) with their own list, filters and editing, out of the
// Support tickets list. Shared by the API (/api/admin/sponsorships) and the
// console. Sponsored server orders keep their own pages
// (/admin/support/servers, /admin/support/invoices).
import { z } from "zod";

import { CREATOR_HANDLE_MAX, SPONSORSHIP_STATUSES } from "./creator-limits";
import { SPONSORSHIP_LIMITS } from "./sponsorship-text";

// Without zod, for client bundles: ./sponsorship-text.
export {
	SPONSORSHIP_AMOUNT_FILTERS,
	SPONSORSHIP_LIMITS,
	SPONSORSHIP_PERIOD_RE,
	SPONSORSHIP_STATUS_FILTERS,
	SPONSORSHIP_STATUS_TEXT,
	SPONSORSHIP_TICKET_CATEGORY,
	type SponsorshipAmountFilter,
	type SponsorshipStatusFilter,
} from "./sponsorship-text";

const person = z.object({
	avatar: z.string().nullable(),
	id: z.string(),
	name: z.string(),
	steamId: z.string().nullable(),
});

export const sponsorshipRowSchema = z.object({
	approvedAt: z.string().nullable(),
	approvedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
	createdAt: z.string(),
	id: z.string(),
	link: z.string(),
	/** `YYYY-MM` of `createdAt` (UTC). */
	period: z.string(),
	/** Gems paid for the video; null = not recorded yet. */
	rewardGems: z.number().int().nullable(),
	/** Game server the video shows, as staff wrote it ("" = not set). */
	server: z.string(),
	sponsor: person,
	status: z.enum(SPONSORSHIP_STATUSES),
	/** The request's conversation; null only when the ticket is gone. */
	ticketNumber: z.number().int().nullable(),
	youtubeHandle: z.string(),
});
export type SponsorshipRow = z.infer<typeof sponsorshipRowSchema>;

export const sponsorshipListResponse = z.object({
	items: z.array(sponsorshipRowSchema),
	/** Pass as `cursor` for the next page; null = the last page. */
	nextCursor: z.string().nullable(),
});
export type SponsorshipListResponse = z.infer<typeof sponsorshipListResponse>;

export const sponsorshipDetailSchema = sponsorshipRowSchema.extend({
	/** Staff member who added it on the sponsor's behalf; null = the sponsor. */
	addedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
	/** What the sponsor wrote with the request ("" on older requests). */
	description: z.string(),
	/**
	 * Sponsored server orders of the same player, for the owner only (their
	 * pages, /admin/support/servers/:number, are root only); [] for others.
	 */
	sponsoredServers: z.array(
		z.object({
			label: z.string(),
			number: z.number().int(),
			status: z.string(),
		})
	),
	/** Legacy ticket status of the conversation (0 closed); null without one. */
	ticketStatus: z.number().int().nullable(),
});
export type SponsorshipDetail = z.infer<typeof sponsorshipDetailSchema>;

const reward = z
	.number()
	.int()
	.min(0)
	.max(SPONSORSHIP_LIMITS.rewardMax)
	.nullable();
const server = z.string().trim().max(SPONSORSHIP_LIMITS.serverMax);
const handle = z
	.string()
	.trim()
	.min(1)
	.max(CREATOR_HANDLE_MAX + 1);

/** POST /api/admin/sponsorships: add one on a sponsor's behalf. */
export const sponsorshipCreateSchema = z.object({
	description: z.string().trim().max(SPONSORSHIP_LIMITS.descriptionMax),
	link: z.string().trim().min(1).max(500),
	rewardGems: reward.optional(),
	server: server.optional(),
	/** The sponsor: SteamID in any format. */
	steamId: z.string().trim().min(1).max(64),
	youtubeHandle: handle,
});
export type SponsorshipCreateInput = z.infer<typeof sponsorshipCreateSchema>;

/**
 * PATCH /api/admin/sponsorships/:id. Approving goes through the approve
 * action (it gives the creator tag), so the status here is pending or
 * rejected, and only while the sponsorship is not approved.
 */
export const sponsorshipUpdateSchema = z
	.object({
		description: z.string().trim().max(SPONSORSHIP_LIMITS.descriptionMax),
		link: z.string().trim().min(1).max(500),
		rewardGems: reward,
		server,
		status: z.enum(["pending", "rejected"]),
		youtubeHandle: handle,
	})
	.partial();
export type SponsorshipUpdateInput = z.infer<typeof sponsorshipUpdateSchema>;
