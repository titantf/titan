/**
 * The statuses and list filters of the staff applications, and their words,
 * without zod for client bundles (`@hype/contracts/admin-applications`
 * re-exports them next to its schemas).
 */
import { STAFF_POSITIONS } from "./staff-positions";

export const APPLICATION_STATUSES = [
	"new",
	"reviewing",
	"accepted",
	"rejected",
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

/** Accepted or rejected: staff decided it, and its retention period runs. */
export const isDecidedApplicationStatus = (
	status: ApplicationStatus | undefined
): boolean => status === "accepted" || status === "rejected";

export const APPLICATION_STATUS_TEXT: Record<ApplicationStatus, string> = {
	accepted: "Accepted",
	new: "New",
	rejected: "Rejected",
	reviewing: "Reviewing",
};

/** Position filter of the list (`all` = every position). */
export const APPLICATION_ROLE_FILTERS = ["all", ...STAFF_POSITIONS] as const;
export type ApplicationRoleFilter = (typeof APPLICATION_ROLE_FILTERS)[number];

/** Status filter of the list (`all` = every status). */
export const APPLICATION_STATUS_FILTERS = [
	"all",
	...APPLICATION_STATUSES,
] as const;
export type ApplicationStatusFilter =
	(typeof APPLICATION_STATUS_FILTERS)[number];

/** Date filter: sent in the last 7, 30, 90 or 365 days. */
export const APPLICATION_DATE_FILTERS = [
	"all",
	"7d",
	"30d",
	"90d",
	"365d",
] as const;
export type ApplicationDateFilter = (typeof APPLICATION_DATE_FILTERS)[number];

/** Days of each date filter. */
export const APPLICATION_DATE_DAYS: Record<
	Exclude<ApplicationDateFilter, "all">,
	number
> = { "7d": 7, "30d": 30, "90d": 90, "365d": 365 };

/** Eligibility filter: every check passes, or at least one fails. */
export const APPLICATION_ELIGIBILITY_FILTERS = [
	"all",
	"eligible",
	"not-eligible",
] as const;
export type ApplicationEligibilityFilter =
	(typeof APPLICATION_ELIGIBILITY_FILTERS)[number];

export const APPLICATION_TEXT_MAX = 8000;
