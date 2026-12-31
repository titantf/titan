// Words and tones of a staff application, shared by the list, the page and
// the editor (/admin/applications, #1363).
import { hasRole } from "@hype/auth/role-rank";
import type {
	ApplicationDateFilter,
	ApplicationEligibilityFilter,
	ApplicationRoleFilter,
	ApplicationRow,
	ApplicationStatus,
	ApplicationStatusFilter,
	ApplicationUpdateInput,
} from "@hype/contracts/admin-applications";
import type { EligibilityCheck } from "@hype/contracts/staff-eligibility";
import {
	isCandidatePosition,
	STAFF_POSITION_TITLES,
	STAFF_POSITIONS,
	type StaffPosition,
} from "@hype/contracts/staff-positions";

import type { Tone } from "@/components/admin/kit/status-pill";
import { changedFields } from "@/lib/changed-fields";

export const STATUS_TONE: Record<ApplicationStatus, Tone> = {
	accepted: "good",
	new: "accent",
	rejected: "bad",
	reviewing: "wait",
};

export const ROLE_OPTIONS: { label: string; value: ApplicationRoleFilter }[] = [
	{ label: "All roles", value: "all" },
	...STAFF_POSITIONS.map((value) => ({
		label: STAFF_POSITION_TITLES[value],
		value,
	})),
];

export const STATUS_OPTIONS: {
	label: string;
	value: ApplicationStatusFilter;
}[] = [
	{ label: "All", value: "all" },
	{ label: "New", value: "new" },
	{ label: "Reviewing", value: "reviewing" },
	{ label: "Accepted", value: "accepted" },
	{ label: "Rejected", value: "rejected" },
];

export const DATE_OPTIONS: { label: string; value: ApplicationDateFilter }[] = [
	{ label: "Any time", value: "all" },
	{ label: "7 days", value: "7d" },
	{ label: "30 days", value: "30d" },
	{ label: "90 days", value: "90d" },
	{ label: "A year", value: "365d" },
];

export const ELIGIBILITY_OPTIONS: {
	label: string;
	value: ApplicationEligibilityFilter;
}[] = [
	{ label: "Anyone", value: "all" },
	{ label: "Eligible", value: "eligible" },
	{ label: "Not eligible", value: "not-eligible" },
];

/** "Moderator", "Card designer". */
export const positionText = (position: StaffPosition) =>
	STAFF_POSITION_TITLES[position];

/** The staff role behind each position; a title or a design is no role. */
const POSITION_ROLE: Record<StaffPosition, "admin" | "mod" | null> = {
	admin: "admin",
	"card-designer": null,
	hero: null,
	moderator: "mod",
};

/**
 * The staff role an accepted applicant should have and does not; null when
 * it is not accepted, they have it (or a higher one), or there is none.
 */
export function missingRole({
	applicant,
	position,
	status,
}: Pick<ApplicationRow, "position" | "status"> & {
	applicant: { role: string };
}): "admin" | "mod" | null {
	const role = POSITION_ROLE[position];
	return status === "accepted" && role && !hasRole(applicant.role, role)
		? role
		: null;
}

/**
 * Staff still have to decide: it is new or in review, or its conversation was
 * closed and nobody set a decision.
 */
export const isUndecided = ({
	status,
	statusSet,
}: {
	status: ApplicationStatus;
	statusSet: boolean;
}): boolean =>
	status === "new" ||
	status === "reviewing" ||
	(status === "rejected" && !statusSet);

/** What the "Edit" window of an application holds. */
export interface EditDraft {
	listed: boolean;
	pitch: string;
	position: StaffPosition;
	status: ApplicationStatus;
}

/**
 * Only what the window changed: others may decide while it is open. A new
 * status from a window that opened before there was a decision is refused once
 * there is one; a decision is changed by somebody who saw it.
 */
export function applicationEdits(
	draft: EditDraft,
	start: EditDraft,
	wasUndecided: boolean
): ApplicationUpdateInput {
	const { listed, pitch, ...changed } = changedFields(draft, start);
	const candidacy = isCandidatePosition(draft.position);
	return {
		...changed,
		...(candidacy && listed !== undefined ? { listed } : {}),
		...(candidacy && pitch !== undefined ? { pitch } : {}),
		...(changed.status !== undefined && wasUndecided
			? { undecided: true }
			: {}),
	};
}

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/**
 * What the applicant has against a requirement, for staff (the check's own
 * `detail` speaks to the applicant): "40 of 100 hours", "Not linked".
 */
export function checkProgress(c: EligibilityCheck): string {
	if (c.key === "discord") {
		return c.met ? "Linked" : "Not linked";
	}
	if (c.key === "cleanRecord") {
		if (c.met) {
			return "Clean record";
		}
		return c.unit === "yes"
			? "Banned now"
			: `Last ban ${plural(c.have, "day")} ago`;
	}
	if (c.unit === "level") {
		return `Level ${c.have} of ${c.need}`;
	}
	return `${c.have} of ${c.need} ${c.unit}`;
}
