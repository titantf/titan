// What a refused save says, in the player's words. The saves routes answer
// with the creation error codes of @hype/contracts/tf2-creations; anything
// else falls back to the server's own message.

import type {
	Issue,
	Tf2CreationErrorCode,
} from "@hype/contracts/tf2-creations/index";

import { ApiError } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";

const TEXT: Readonly<Record<Tf2CreationErrorCode, string>> = {
	CREATION_QUOTA_EXCEEDED:
		"You have as many loadouts as one account can keep. Delete one, then save again.",
	LOADOUT_ITEMS_INVALID:
		"This class can't wear one of these items. Change it, then save again.",
	NAME_NOT_ALLOWED: "That name can't be shown here. Pick another one.",
	OWN_CREATION: "This loadout is yours, so it's in My loadouts already.",
	SAVED_LIST_FULL: "Your saved list is full. Remove one, then save again.",
	TF2_CATALOG_UNAVAILABLE:
		"The TF2 item list can't be read right now. Try again in a minute.",
};

const isCreationCode = (code: string): code is Tf2CreationErrorCode =>
	code in TEXT;

/** The first item the catalog refused, as the server words it. */
function firstIssue(details: unknown): string | undefined {
	const issues = (details as { issues?: Issue[] } | undefined)?.issues;
	return Array.isArray(issues) ? issues[0]?.message : undefined;
}

export function loadoutErrorText(error: unknown): string {
	if (error instanceof ApiError && isCreationCode(error.code)) {
		const issue =
			error.code === "LOADOUT_ITEMS_INVALID"
				? firstIssue(error.details)
				: undefined;
		return issue ? `${issue}. Change it, then save again.` : TEXT[error.code];
	}
	if (error instanceof ApiError && error.status === 401) {
		return "Sign in with Steam first.";
	}
	return errorMessage(error, "That didn't go through. Try again.");
}
