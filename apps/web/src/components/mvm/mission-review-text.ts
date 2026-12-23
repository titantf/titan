// What the Mission Maker says about sending a mission to the Workshop for
// review (titantf/titan#1490, #1531): the status in words, and every refused
// send as one plain sentence. No React, so the staff page reads it too.
import {
	MISSION_SUBMISSION_ERROR_CODES as CODES,
	MISSION_SUBMISSIONS_OPEN_MAX,
	MISSION_SUBMISSIONS_PER_HOUR,
	type MissionCheck,
	type MissionSubmission,
} from "@hype/contracts/mission-submissions";
import type { Visibility } from "@hype/contracts/tf2-creations/index";
import type { ReviewResult } from "@hype/contracts/workshop";

import type { Tone } from "@/components/admin/kit/status-pill";
import { ApiError } from "@/lib/api-client";

import { missionErrorText } from "./mission-account";
import { type Draft, hasUnsavedChanges } from "./mission-drafts";

/** The status words of the Workshop, which holds the entry. */
export const REVIEW_STATUS: Readonly<
	Record<ReviewResult, { label: string; tone: Tone }>
> = {
	accepted: { label: "Accepted", tone: "good" },
	changes: { label: "Needs changes", tone: "accent" },
	closed: { label: "Closed", tone: "neutral" },
	closed_mod: { label: "Closed by Mod", tone: "bad" },
	pending: { label: "Pending", tone: "wait" },
};

const STATUS_HINT: Readonly<Record<ReviewResult, string>> = {
	accepted:
		"Staff saved this mission to the mission pool. Changed it since? Send in a new version.",
	changes: "Change the mission, then send in a new version.",
	closed:
		"You took this mission back. Send in a new version to have it reviewed.",
	closed_mod: "You can change the mission and send in a new version.",
	pending:
		"Staff look at the version you sent. To change it, take it back, edit it and send it again.",
};

export const statusHint = (result: ReviewResult): string => STATUS_HINT[result];

/** Which version plays while a newer one is not accepted; else null. */
export function versionText({
	approvedVersion,
	result,
	version,
}: Pick<MissionSubmission, "approvedVersion" | "result" | "version">):
	| string
	| null {
	if (!approvedVersion || approvedVersion === version) {
		return version > 1 ? `Version ${version}` : null;
	}
	const playing = `Version ${approvedVersion} is on the servers`;
	return result === "pending"
		? `${playing}, version ${version} waits for staff.`
		: `${playing}, version ${version} is not.`;
}

/** A mission in review is sent already; any other one can go (again). */
export const canSend = (submission: MissionSubmission | null): boolean =>
	submission?.result !== "pending";

/** Before staff decide, the maker can take it back. */
export const canTakeBack = (submission: MissionSubmission | null): boolean =>
	submission?.result === "pending" || submission?.result === "changes";

export const sendLabel = (submission: MissionSubmission | null): string =>
	submission ? "Send new version" : "Submit to Workshop";

/** The server reads the saved mission, so anything newer is saved first. */
export const needsSave = (
	draft: Draft,
	mine: boolean,
	visibility: Visibility
): boolean =>
	!mine || hasUnsavedChanges(draft) || draft.remote?.visibility !== visibility;

const isCheck = (value: unknown): value is MissionCheck => {
	const check = value as Partial<MissionCheck> | null;
	return (
		typeof check === "object" &&
		check !== null &&
		typeof check.message === "string" &&
		(check.level === "error" || check.level === "warning")
	);
};

/** The list of a 422 "needs fixes" answer; empty for every other error. */
export function fixesOf(error: unknown): MissionCheck[] {
	if (!(error instanceof ApiError && error.code === CODES.needsFixes)) {
		return [];
	}
	const details = error.details as { checks?: unknown } | null | undefined;
	return Array.isArray(details?.checks) ? details.checks.filter(isCheck) : [];
}

const TEXT: Readonly<Partial<Record<string, string>>> = {
	[CODES.alreadyWaiting]: "This mission is already waiting for review.",
	[CODES.nameTaken]:
		"Another mission already has this file name. Rename your mission, then send it again.",
	[CODES.needsFixes]: "This mission needs fixes before staff can review it.",
	[CODES.tooManyOpen]: `You can have ${MISSION_SUBMISSIONS_OPEN_MAX} missions in review at a time. Take one back, or wait until staff decide on one.`,
	RATE_LIMITED: `You can send in ${MISSION_SUBMISSIONS_PER_HOUR} missions an hour. Try again later.`,
};

/** Why the mission was not sent in; a 403 says it in the server's words. */
export function sendErrorText(error: unknown): string {
	const text = error instanceof ApiError ? TEXT[error.code] : undefined;
	return text ?? missionErrorText(error);
}

/** Why the mission could not be taken back. */
export function takeBackErrorText(error: unknown): string {
	if (error instanceof ApiError && error.status === 404) {
		return "This mission is not in review any more.";
	}
	return missionErrorText(error);
}
