// Reward tickets: earned when staff approve a player's report or accept their
// workshop item, spent only on Titan+ time. Tickets have no cash value and
// never convert into gems, credits or metal.
//
// Shared by the API (apps/server routes/commerce/tickets.ts,
// routes/admin/tickets.ts, the report review in routes/support/admin.ts) and
// the web pages (/gems/tickets, /admin/commerce/tickets).
import { z } from "zod";

/** Defaults until staff save the settings (admin, Economy > Tickets). */
export const REWARD_TICKET_DEFAULTS = {
	perReport: 1,
	perWorkshop: 3,
	redeemCost: 10,
	redeemDays: 7,
} as const;

export const REWARD_TICKET_LIMITS = {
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

/** Ledger line text, shared by the player and staff views. */
export const REWARD_TICKET_REASON_TEXT: Record<
	RewardTicketEntryReason,
	string
> = {
	"redeem.plus": "Redeemed for Titan+",
	"report.approved": "Report approved",
	"report.reversed": "Report approval reversed",
	"staff.grant": "Granted by staff",
	"staff.remove": "Removed by staff",
	"workshop.accepted": "Workshop item accepted",
	"workshop.reversed": "Workshop acceptance reversed",
};

export const rewardTicketSettingsSchema = z.object({
	perReport: z.number().int().min(0).max(REWARD_TICKET_LIMITS.maxPerReport),
	perWorkshop: z.number().int().min(0).max(REWARD_TICKET_LIMITS.maxPerWorkshop),
	redeemCost: z.number().int().min(1).max(REWARD_TICKET_LIMITS.maxRedeemCost),
	redeemDays: z.number().int().min(1).max(REWARD_TICKET_LIMITS.maxRedeemDays),
});
export type RewardTicketSettings = z.infer<typeof rewardTicketSettingsSchema>;

/** PUT /api/admin/tickets/settings */
export const rewardTicketSettingsInputSchema =
	rewardTicketSettingsSchema.extend({
		reason: z.string().trim().min(3).max(500),
	});
export type RewardTicketSettingsInput = z.input<
	typeof rewardTicketSettingsInputSchema
>;

export const rewardTicketSettingsResponse = rewardTicketSettingsSchema.extend({
	updatedAt: z.string().nullable(),
});
export type RewardTicketSettingsResponse = z.infer<
	typeof rewardTicketSettingsResponse
>;

export const rewardTicketEntrySchema = z.object({
	balanceAfter: z.number(),
	createdAt: z.string(),
	delta: z.number(),
	id: z.string(),
	note: z.string(),
	reason: z.enum(REWARD_TICKET_ENTRY_REASONS),
	refId: z.string().nullable(),
	refType: z.string().nullable(),
	shortfall: z.number(),
	text: z.string(),
});
export type RewardTicketEntry = z.infer<typeof rewardTicketEntrySchema>;

export const rewardTicketEntriesResponse = z.object({
	items: z.array(rewardTicketEntrySchema),
	nextCursor: z.string().nullable(),
});

export const rewardTicketSummarySchema = z.object({
	balance: z.number(),
	earned: z.number(),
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

/** POST /api/admin/tickets/users/:id/adjust */
export const rewardTicketAdjustInputSchema = z.object({
	delta: z
		.number()
		.int()
		.min(-REWARD_TICKET_LIMITS.maxAdjust)
		.max(REWARD_TICKET_LIMITS.maxAdjust)
		.refine((n) => n !== 0, "Enter a number other than 0"),
	reason: z.string().trim().min(3).max(500),
});
export type RewardTicketAdjustInput = z.input<
	typeof rewardTicketAdjustInputSchema
>;

export const rewardTicketAdjustResponse = z.object({
	balance: z.number(),
	delta: z.number(),
	shortfall: z.number(),
});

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
