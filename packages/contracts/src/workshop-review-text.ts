/**
 * The kinds and outcomes of a Workshop review, and their words, without zod
 * for client bundles (`@hype/contracts/workshop-reviews` re-exports them next
 * to its schemas).
 */

/**
 * What the vote is about.
 * - `submission`: an item, weapon, map or other thing sent to the Workshop.
 * - `mission`: a Mission Maker mission.
 * - `suggestion`: a balance suggestion that passed the player vote.
 * - `balance`: a balance change by a staff member.
 */
export const WORKSHOP_REVIEW_KINDS = [
	"submission",
	"mission",
	"suggestion",
	"balance",
] as const;
export type WorkshopReviewKind = (typeof WORKSHOP_REVIEW_KINDS)[number];

export const WORKSHOP_REVIEW_CHOICES = ["accept", "decline"] as const;
export type WorkshopReviewChoice = (typeof WORKSHOP_REVIEW_CHOICES)[number];

/** `void`: nothing left to decide (taken back, sent back for changes). */
export const WORKSHOP_REVIEW_OUTCOMES = [
	"accepted",
	"declined",
	"void",
] as const;
export type WorkshopReviewOutcome = (typeof WORKSHOP_REVIEW_OUTCOMES)[number];

export const WORKSHOP_REVIEW_KIND_TEXT: Record<WorkshopReviewKind, string> = {
	balance: "Balance change",
	mission: "Mission",
	submission: "Workshop submission",
	suggestion: "Balance suggestion",
};

export const WORKSHOP_REVIEW_OUTCOME_TEXT: Record<
	WorkshopReviewOutcome,
	string
> = {
	accepted: "Accepted",
	declined: "Declined",
	void: "Closed",
};
