// Workshop reviews: every submission and every balance change is accepted or
// declined by a staff vote, never by one person and never by its creator
// (apps/server/src/services/workshop-reviews/). The rules of the vote are the
// ones for bans (./staff-votes.ts) with their own settings. Shared by the API
// (/api/admin/workshop-reviews) and the staff console
// (/admin/workshop-reviews).
import { z } from "zod";

import { balanceAttribute } from "./balance/schemas";
import {
	STAFF_VOTE_SORTS,
	STAFF_VOTE_STATUSES,
	staffVotePerson,
	staffVoteReason,
	staffVoteRulesSchema,
	staffVoteSettingsReason,
} from "./staff-votes";
import {
	WORKSHOP_REVIEW_CHOICES,
	WORKSHOP_REVIEW_KINDS,
	WORKSHOP_REVIEW_OUTCOMES,
} from "./workshop-review-text";

// Without zod, for client bundles: ./workshop-review-text.
export {
	WORKSHOP_REVIEW_CHOICES,
	WORKSHOP_REVIEW_KIND_TEXT,
	WORKSHOP_REVIEW_KINDS,
	WORKSHOP_REVIEW_OUTCOME_TEXT,
	WORKSHOP_REVIEW_OUTCOMES,
	type WorkshopReviewChoice,
	type WorkshopReviewKind,
	type WorkshopReviewOutcome,
} from "./workshop-review-text";

/** The version of the proposal the voter read. A newer one refuses the vote. */
const revision = z.number().int().min(1);

export const workshopReviewVoteInputSchema = z.object({
	choice: z.enum(WORKSHOP_REVIEW_CHOICES),
	reason: staffVoteReason,
	revision,
});
export type WorkshopReviewVoteInput = z.infer<
	typeof workshopReviewVoteInputSchema
>;

/** Root decides an overdue vote (logged, all staff are told). */
export const workshopReviewDecideInputSchema = z.object({
	outcome: z.enum(["accepted", "declined"]),
	reason: staffVoteReason,
	revision,
});
export type WorkshopReviewDecideInput = z.infer<
	typeof workshopReviewDecideInputSchema
>;

export const workshopReviewSettingsInputSchema = staffVoteRulesSchema.extend({
	reason: staffVoteSettingsReason,
});
export type WorkshopReviewSettingsInput = z.infer<
	typeof workshopReviewSettingsInputSchema
>;

export const workshopReviewSettingsResponse = staffVoteRulesSchema.extend({
	updatedAt: z.string().nullable(),
});
export type WorkshopReviewSettingsResponse = z.infer<
	typeof workshopReviewSettingsResponse
>;

export const workshopReviewVoteSchema = z.object({
	choice: z.enum(WORKSHOP_REVIEW_CHOICES),
	createdAt: z.string(),
	reason: z.string(),
	voter: staffVotePerson,
});

/** One line of what goes live, e.g. Price: 300, or a stat before and after. */
export const workshopReviewLineSchema = z.object({
	/** What it is now, for a change; null when there is nothing to compare. */
	before: z.string().nullable(),
	label: z.string(),
	value: z.string(),
});
export type WorkshopReviewLine = z.infer<typeof workshopReviewLineSchema>;

/** One weapon of a balance change as it is, and as it would be. */
export const workshopReviewEditSchema = z.object({
	after: z.array(balanceAttribute),
	before: z.array(balanceAttribute),
	/** The weapon's id in its list. */
	id: z.string(),
	name: z.string(),
});
export type WorkshopReviewEdit = z.infer<typeof workshopReviewEditSchema>;

export const workshopReviewSummarySchema = z.object({
	accept: z.number().int(),
	/** The viewer is one of the voters and has not voted yet. */
	canVote: z.boolean(),
	createdAt: z.string(),
	creator: staffVotePerson.nullable(),
	decidedAt: z.string().nullable(),
	decline: z.number().int(),
	dueAt: z.string(),
	eligible: z.number().int(),
	id: z.string(),
	kind: z.enum(WORKSHOP_REVIEW_KINDS),
	/** The viewer made it, so they never vote on it. */
	mine: z.boolean(),
	/** The viewer's own vote, if any. */
	myVote: z.enum(WORKSHOP_REVIEW_CHOICES).nullable(),
	outcome: z.enum(WORKSHOP_REVIEW_OUTCOMES).nullable(),
	/** Root decided it without the vote. */
	override: z.boolean(),
	required: z.number().int(),
	revision: z.number().int(),
	status: z.enum(STAFF_VOTE_STATUSES),
	/** The page of what is voted on; null when it has none. */
	subjectHref: z.string().nullable(),
	title: z.string(),
});
export type WorkshopReviewSummary = z.infer<typeof workshopReviewSummarySchema>;

export const workshopReviewListResponse = z.object({
	items: z.array(workshopReviewSummarySchema),
});
export type WorkshopReviewListResponse = z.infer<
	typeof workshopReviewListResponse
>;

export const workshopReviewDetailSchema = workshopReviewSummarySchema.extend({
	/** Why it can't be accepted yet, in words for staff; null when it can. */
	blocked: z.string().nullable(),
	/** Root may decide it now: it is overdue, or nobody can vote. */
	canDecide: z.boolean(),
	/** When the last change cleared the votes, and what changed. */
	changedAt: z.string().nullable(),
	changeNote: z.string().nullable(),
	/** Root's or the system's note on how it ended. */
	closingNote: z.string().nullable(),
	decidedBy: staffVotePerson.nullable(),
	/** Every value of the weapons it changes; empty for other kinds. */
	edits: z.array(workshopReviewEditSchema),
	/** What goes live when it is accepted. */
	lines: z.array(workshopReviewLineSchema),
	/** Why the creator wants it; null when they gave no reason. */
	note: z.string().nullable(),
	/** What players voted, for staff to read; null where players don't vote. */
	playerVote: z
		.object({ down: z.number().int(), up: z.number().int() })
		.nullable(),
	/** The staff member who last set what goes live, if any. */
	proposedBy: staffVotePerson.nullable(),
	/** The submission, mission or suggestion; the vote itself for `balance`. */
	subjectId: z.string(),
	votes: z.array(workshopReviewVoteSchema),
	/** Voters still to vote. */
	waitingOn: z.array(staffVotePerson),
});
export type WorkshopReviewDetail = z.infer<typeof workshopReviewDetailSchema>;

export const WORKSHOP_REVIEW_SORTS = STAFF_VOTE_SORTS;
