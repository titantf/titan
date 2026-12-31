// The answers of a community vote as an edit or a new vote sends them.
import { hasSameOptions, SAME_OPTIONS_MESSAGE } from "@hype/contracts/polls";
import { VoteOptionModel } from "@hype/db";

import { cleanText } from "../../lib/sanitize";
import { type ClientSession, type ObjectId, WorkshopError } from "./common";
import { voteText } from "./vote-rules";

export const cleanOptions = (options: readonly string[]) =>
	options.map((option) => cleanText(option)).filter(Boolean);

/** Nobody could tell two options with the same words apart. */
export function assertOptionsDiffer(options: readonly string[]): void {
	if (hasSameOptions(options)) {
		throw new WorkshopError(422, "SAME_OPTIONS", SAME_OPTIONS_MESSAGE);
	}
}

/**
 * After the first ballot the options stay. Someone may vote while the edit page
 * is open, so new options are refused instead of dropped (#5930). None at all
 * means unchanged.
 */
export async function assertOptionsKept(
	voteId: ObjectId,
	options: readonly string[],
	responses: number,
	session: ClientSession
): Promise<void> {
	if (responses === 0 || options.length === 0) {
		return;
	}
	const stored = await VoteOptionModel.find(
		{ voteId },
		{ legacyId: 1, text: 1 }
	)
		.sort("position _id")
		.session(session)
		.lean();
	// The words the edit page shows.
	const kept = cleanOptions(stored.map((row) => voteText(row, row.text)));
	if (
		kept.length !== options.length ||
		kept.some((text, index) => text !== options[index])
	) {
		throw new WorkshopError(
			409,
			"OPTIONS_LOCKED",
			"Players have voted by now, so the options can no longer change. Reload the page to save the rest."
		);
	}
}
