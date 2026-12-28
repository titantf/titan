/**
 * The words, filters and limits of the sponsorship requests, without zod for
 * client bundles (`@hype/contracts/admin-sponsorships` re-exports them next to
 * its schemas).
 */
import { SPONSORSHIP_STATUSES, type SponsorshipStatus } from "./creator-limits";

/** The ticket category of a sponsorship request (its conversation). */
export const SPONSORSHIP_TICKET_CATEGORY = "Sponsorship Request";

export const SPONSORSHIP_STATUS_TEXT: Record<SponsorshipStatus, string> = {
	approved: "Approved",
	pending: "Pending",
	rejected: "Rejected",
};

/** Status filter of the list (`all` = every status). */
export const SPONSORSHIP_STATUS_FILTERS = [
	"all",
	...SPONSORSHIP_STATUSES,
] as const;
export type SponsorshipStatusFilter =
	(typeof SPONSORSHIP_STATUS_FILTERS)[number];

/** Amount filter: rows with a recorded reward, or none yet. */
export const SPONSORSHIP_AMOUNT_FILTERS = ["all", "paid", "unpaid"] as const;
export type SponsorshipAmountFilter =
	(typeof SPONSORSHIP_AMOUNT_FILTERS)[number];

export const SPONSORSHIP_LIMITS = {
	/** As long as the sponsor's own form takes, so staff can save every request. */
	descriptionMax: 8000,
	/** Gems; a video's reward is views × 1 to 3 gems. */
	rewardMax: 100_000_000,
	serverMax: 80,
} as const;

/** `YYYY-MM`: the month a sponsorship was requested in (its period). */
export const SPONSORSHIP_PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
