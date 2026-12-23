// Ban reviews: no single staff member decides a long ban, an appeal or the
// lifting of someone else's ban alone. Each such case is put to a staff vote
// (apps/server/src/services/admin/ban-reviews.ts); a share of the staff must
// agree. Shared by the API (/api/admin/ban-reviews) and the staff console
// (/admin/ban-reviews).
import { z } from "zod";

/**
 * Why a case was opened.
 * - `ban`: a website ban of at least `reviewMinDays` days (or permanent). The
 *   ban holds while staff vote.
 * - `appeal`: the banned player appealed.
 * - `unban`: a staff member asked to lift a ban someone else issued.
 */
export const BAN_REVIEW_KINDS = ["ban", "appeal", "unban"] as const;
export type BanReviewKind = (typeof BAN_REVIEW_KINDS)[number];

/** A vote: keep the ban, or lift it. */
export const BAN_REVIEW_CHOICES = ["uphold", "lift"] as const;
export type BanReviewChoice = (typeof BAN_REVIEW_CHOICES)[number];

/**
 * Why a ban is lifted (#221). Only a ban called false gives the staff member
 * who issued it a strike; everything else (served long enough, a second
 * chance, too long for what it was) does not.
 */
export const BAN_LIFT_REASONS = ["false-ban", "other"] as const;
export type BanLiftReason = (typeof BAN_LIFT_REASONS)[number];

export const BAN_LIFT_REASON_TEXT: Record<BanLiftReason, string> = {
	"false-ban": "False ban",
	other: "Lifted for another reason",
};

/** The words for a stored `falseBan`; null when nothing was lifted. */
export const banLiftText = (
	falseBan: boolean | null | undefined
): string | null =>
	typeof falseBan === "boolean"
		? BAN_LIFT_REASON_TEXT[falseBan ? "false-ban" : "other"]
		: null;

/**
 * How a case ended. `void`: nothing left to decide (the ban ran out, the
 * issuer lifted their own ban, or a newer ban replaced it).
 */
export const BAN_REVIEW_OUTCOMES = ["upheld", "lifted", "void"] as const;
export type BanReviewOutcome = (typeof BAN_REVIEW_OUTCOMES)[number];

export const BAN_REVIEW_STATUSES = ["open", "closed"] as const;
export type BanReviewStatus = (typeof BAN_REVIEW_STATUSES)[number];

/** List order: open cases default to oldest first, decided ones to newest. */
export const BAN_REVIEW_SORTS = ["oldest", "newest"] as const;
export type BanReviewSort = (typeof BAN_REVIEW_SORTS)[number];

/** Defaults until root saves the settings. */
export const BAN_REVIEW_DEFAULTS = {
	/** Fewest votes a side needs, whatever the share (capped at the voters). */
	minimum: 2,
	/** Share of the eligible staff a side needs, in percent. */
	percent: 30,
	/** Website bans this long or longer (or permanent) go to a vote. */
	reviewMinDays: 7,
} as const;

export const BAN_REVIEW_LIMITS = {
	maxMinimum: 20,
	maxReviewMinDays: 3650,
	/** Shortest reason a vote or a root decision takes. */
	minReason: 10,
} as const;

/** Voters who have not voted are reminded once after this long. */
export const BAN_REVIEW_REMINDER_HOURS = 48;
/** An open case past this is escalated to root (the ban stays as it is). */
export const BAN_REVIEW_DUE_DAYS = 7;

/**
 * Votes one side needs: `percent` of the eligible staff, rounded up, at least
 * `minimum`, never more than there are voters. 0 when nobody may vote (then
 * only root can decide).
 */
export function requiredVotes(
	eligible: number,
	settings: { minimum: number; percent: number }
): number {
	if (eligible <= 0) {
		return 0;
	}
	const share = Math.ceil((settings.percent / 100) * eligible - 1e-9);
	return Math.min(eligible, Math.max(settings.minimum, share, 1));
}

const reason = z.string().trim().min(BAN_REVIEW_LIMITS.minReason).max(1000);

/** A lift always says whether the ban was false (it decides a strike). */
const sayWhy = {
	message: "Say whether it was a false ban or is lifted for another reason",
	path: ["falseBan"],
};

export const banReviewVoteInputSchema = z
	.object({
		choice: z.enum(BAN_REVIEW_CHOICES),
		/** With `lift`: the ban was false. Not used with `uphold`. */
		falseBan: z.boolean().optional(),
		reason,
	})
	.refine((v) => v.choice !== "lift" || v.falseBan !== undefined, sayWhy);
export type BanReviewVoteInput = z.infer<typeof banReviewVoteInputSchema>;

/** Root decides a case without the vote (logged, all staff are told). */
export const banReviewDecideInputSchema = z
	.object({
		/** With `lifted`: the ban was false. Not used with `upheld`. */
		falseBan: z.boolean().optional(),
		outcome: z.enum(["upheld", "lifted"]),
		reason,
	})
	.refine((v) => v.outcome !== "lifted" || v.falseBan !== undefined, sayWhy);
export type BanReviewDecideInput = z.infer<typeof banReviewDecideInputSchema>;

export const banReviewSettingsSchema = z.object({
	minimum: z.number().int().min(1).max(BAN_REVIEW_LIMITS.maxMinimum),
	percent: z.number().int().min(1).max(100),
	reviewMinDays: z
		.number()
		.int()
		.min(1)
		.max(BAN_REVIEW_LIMITS.maxReviewMinDays),
});
export type BanReviewSettings = z.infer<typeof banReviewSettingsSchema>;

export const banReviewSettingsInputSchema = banReviewSettingsSchema.extend({
	reason: z.string().trim().min(3).max(500),
});
export type BanReviewSettingsInput = z.infer<
	typeof banReviewSettingsInputSchema
>;

export const banReviewSettingsResponse = banReviewSettingsSchema.extend({
	updatedAt: z.string().nullable(),
});
export type BanReviewSettingsResponse = z.infer<
	typeof banReviewSettingsResponse
>;

const person = z.object({
	avatar: z.string().nullable(),
	id: z.string(),
	name: z.string(),
	/** Opens the player's profile card in the staff lists (#1071). */
	steamId: z.string().nullable(),
});
export type BanReviewPerson = z.infer<typeof person>;

export const banReviewVoteSchema = z.object({
	choice: z.enum(BAN_REVIEW_CHOICES),
	createdAt: z.string(),
	/** A lift vote that called the ban false; null for keep and older votes. */
	falseBan: z.boolean().nullable(),
	reason: z.string(),
	voter: person,
});
export type BanReviewVote = z.infer<typeof banReviewVoteSchema>;

export const banReviewSummarySchema = z.object({
	ban: z.object({
		expiresAt: z.string().nullable(),
		issuedBy: person.nullable(),
		permanent: z.boolean(),
		reason: z.string(),
	}),
	/** The viewer is one of this case's voters and has not voted yet. */
	canVote: z.boolean(),
	createdAt: z.string(),
	decidedAt: z.string().nullable(),
	dueAt: z.string(),
	eligible: z.number().int(),
	/** Lifted as a false ban or not; null while open, upheld or decided earlier. */
	falseBan: z.boolean().nullable(),
	id: z.string(),
	kind: z.enum(BAN_REVIEW_KINDS),
	lift: z.number().int(),
	/** The viewer's own vote, if any. */
	myVote: z.enum(BAN_REVIEW_CHOICES).nullable(),
	outcome: z.enum(BAN_REVIEW_OUTCOMES).nullable(),
	/** Root decided it without the vote. */
	override: z.boolean(),
	player: person,
	required: z.number().int(),
	status: z.enum(BAN_REVIEW_STATUSES),
	uphold: z.number().int(),
});
export type BanReviewSummary = z.infer<typeof banReviewSummarySchema>;

export const banReviewListResponse = z.object({
	items: z.array(banReviewSummarySchema),
});
export type BanReviewListResponse = z.infer<typeof banReviewListResponse>;

export const banReviewDetailSchema = banReviewSummarySchema.extend({
	/** Root's or the system's note on how it ended. */
	closingNote: z.string().nullable(),
	decidedBy: person.nullable(),
	requestedBy: person.nullable(),
	/** Why the case was opened (the unban request's or the appeal's text). */
	requestReason: z.string().nullable(),
	ticketNumber: z.number().int().nullable(),
	votes: z.array(banReviewVoteSchema),
	/** Voters still to vote. */
	waitingOn: z.array(person),
});
export type BanReviewDetail = z.infer<typeof banReviewDetailSchema>;

/** POST /api/admin/users/:id/unban: lifted now, or sent to a staff vote. */
export const unbanResponseSchema = z.union([
	z.object({
		ok: z.literal(true),
		pending: z.literal(false),
		revoked: z.number(),
	}),
	z.object({
		ok: z.literal(true),
		pending: z.literal(true),
		reviewId: z.string(),
	}),
]);
export type UnbanResponse = z.infer<typeof unbanResponseSchema>;

export const BAN_REVIEW_KIND_TEXT: Record<BanReviewKind, string> = {
	appeal: "Appeal",
	ban: "Long ban",
	unban: "Unban request",
};

export const BAN_REVIEW_OUTCOME_TEXT: Record<BanReviewOutcome, string> = {
	lifted: "Ban lifted",
	upheld: "Ban upheld",
	void: "Closed",
};
