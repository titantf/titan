// Reward tickets: earned when staff approve a player's report or accept their
// workshop item, spent only on Titan+ time. Tickets have no cash value and
// never convert into gems, credits or metal. The balance is a wallet currency
// (`tickets`): its history is the shared ledger (./ledger).
//
// Shared by the API (apps/server routes/commerce/tickets.ts,
// routes/admin/tickets.ts, the report review in routes/support/admin.ts) and
// the web pages (/inventory/tickets, /admin/commerce/tickets).
import { z } from "zod";

export { REWARD_TICKET_DEFAULTS } from "./reward-ticket-limits";

export const REWARD_TICKET_LIMITS = {
	/** Most tickets one staff grant or removal moves. */
	maxAdjust: 1000,
	maxPerReport: 100,
	maxPerWorkshop: 100,
	maxRedeemCost: 10_000,
	maxRedeemDays: 365,
} as const;

export const REWARD_TICKET_ENTRY_REASONS = [
	"report.approved",
	"report.reversed",
	"workshop.accepted",
	"workshop.reversed",
	"staff.grant",
	"staff.remove",
	"redeem.plus",
] as const;
export type RewardTicketEntryReason =
	(typeof REWARD_TICKET_ENTRY_REASONS)[number];

export const rewardTicketSettingsSchema = z.object({
	perReport: z.number().int().min(0).max(REWARD_TICKET_LIMITS.maxPerReport),
	perWorkshop: z.number().int().min(0).max(REWARD_TICKET_LIMITS.maxPerWorkshop),
	redeemCost: z.number().int().min(1).max(REWARD_TICKET_LIMITS.maxRedeemCost),
	redeemDays: z.number().int().min(1).max(REWARD_TICKET_LIMITS.maxRedeemDays),
});
export type RewardTicketSettings = z.infer<typeof rewardTicketSettingsSchema>;

/** PUT /api/admin/tickets/settings: only what changes. */
export const rewardTicketSettingsInputSchema = rewardTicketSettingsSchema
	.partial()
	.extend({ reason: z.string().trim().min(3).max(500) });
export type RewardTicketSettingsInput = z.input<
	typeof rewardTicketSettingsInputSchema
>;

export const rewardTicketSettingsResponse = rewardTicketSettingsSchema.extend({
	updatedAt: z.string().nullable(),
});
export type RewardTicketSettingsResponse = z.infer<
	typeof rewardTicketSettingsResponse
>;

export const rewardTicketPendingItemSchema = z.object({
	createdAt: z.string(),
	/** Its page on the site. */
	href: z.string(),
	id: z.string(),
	kind: z.enum(["bug", "report", "workshop"]),
	/** Staff answered and have not decided yet. */
	replied: z.boolean(),
	/** Tickets an approval brings now. */
	tickets: z.number(),
	title: z.string(),
});
export type RewardTicketPendingItem = z.infer<
	typeof rewardTicketPendingItemSchema
>;

/** Reports and Workshop items staff have not decided on. */
export const rewardTicketPendingSchema = z.object({
	/** The newest few. */
	items: z.array(rewardTicketPendingItemSchema),
	/** Tickets of all of them together. */
	tickets: z.number(),
	total: z.number(),
});
export type RewardTicketPending = z.infer<typeof rewardTicketPendingSchema>;

export const rewardTicketSummarySchema = z.object({
	balance: z.number(),
	/** Every ticket ever added, less what staff took back. */
	earned: z.number(),
	pending: rewardTicketPendingSchema,
	/** Lifetime Titan+: there is nothing to redeem. */
	plusLifetime: z.boolean(),
	/** Titan+ end (ISO), null when the player has none. */
	plusUntil: z.string().nullable(),
	settings: rewardTicketSettingsSchema,
	spent: z.number(),
});
export type RewardTicketSummary = z.infer<typeof rewardTicketSummarySchema>;

/**
 * POST /api/commerce/tickets/redeem — the price the player confirmed. A
 * price staff changed in between is refused (409 PRICE_CHANGED), never
 * charged.
 */
export const rewardTicketRedeemInputSchema = z.object({
	cost: z.number().int().min(1).max(REWARD_TICKET_LIMITS.maxRedeemCost),
	days: z.number().int().min(1).max(REWARD_TICKET_LIMITS.maxRedeemDays),
});
export type RewardTicketRedeemInput = z.infer<
	typeof rewardTicketRedeemInputSchema
>;

export const rewardTicketRedeemResponse = z.object({
	balance: z.number(),
	cost: z.number(),
	days: z.number(),
	plusUntil: z.string().nullable(),
});
export type RewardTicketRedeemResult = z.infer<
	typeof rewardTicketRedeemResponse
>;

/** Report review on a support ticket (staff). */
export const reportReviewSchema = z.object({
	/** Tickets the reporter holds from this report (0 when not approved). */
	amount: z.number(),
	approved: z.boolean(),
	approvedAt: z.string().nullable(),
	/** Whether this ticket is a report staff can approve. */
	eligible: z.boolean(),
	/** Tickets an approval grants now. */
	perReport: z.number(),
	reporterId: z.string().nullable(),
	reversedAt: z.string().nullable(),
	/** Approver is the reporter (self-approval is refused). */
	self: z.boolean(),
});
export type ReportReview = z.infer<typeof reportReviewSchema>;

export const reportReviewResultSchema = reportReviewSchema.extend({
	/** Tickets this call credited (approve) or took back (reverse). */
	tickets: z.number(),
});
export type ReportReviewResult = z.infer<typeof reportReviewResultSchema>;
