/**
 * The poll that is being written, for a new forum thread and a new activity
 * post (#354), without React (unit-tested). The draft keeps it (#240).
 */
import {
	hasSameOptions,
	POLL_MAX_OPTIONS,
	POLL_MIN_OPTIONS,
	SAME_OPTIONS_MESSAGE,
} from "@hype/contracts/polls";
import type { ThreadDraftPart } from "@hype/contracts/social-limits";

export type PollDraft = NonNullable<ThreadDraftPart["poll"]>;

/** What a draft has besides its text: a post only uses the poll. */
export const EMPTY_THREAD: ThreadDraftPart = {
	locked: false,
	pinned: false,
	poll: null,
	tagIds: [],
	title: "",
};

/** All the option fields, the filled ones first. */
export const pollFields = (poll: PollDraft | null): PollDraft => ({
	length: poll?.length ?? 0,
	options: Array.from(
		{ length: POLL_MAX_OPTIONS },
		(_slot, index) => poll?.options[index] ?? ""
	),
	question: poll?.question ?? "",
});

/** How many option fields show: always an empty one after the last one. */
export const shownOptions = (options: readonly string[]): number =>
	Math.min(
		POLL_MAX_OPTIONS,
		Math.max(
			POLL_MIN_OPTIONS,
			options.findLastIndex((option) => option !== "") + 2
		)
	);

const filled = (poll: PollDraft) =>
	poll.options.map((option) => option.trim()).filter(Boolean);

/** What the poll is sent with (null: no poll). */
export function wantedPoll(poll: PollDraft | null): PollDraft | null {
	const question = poll?.question.trim();
	return poll && question
		? { length: poll.length, options: filled(poll), question }
		: null;
}

/** Why it can't be posted like this, null when it can or is left empty. */
export function pollProblem(poll: PollDraft | null): string | null {
	const options = poll ? filled(poll) : [];
	if (!poll?.question.trim()) {
		return options.length > 0 ? "Write the question of your poll." : null;
	}
	if (options.length < POLL_MIN_OPTIONS) {
		return `A poll needs at least ${POLL_MIN_OPTIONS} options.`;
	}
	return hasSameOptions(options) ? SAME_OPTIONS_MESSAGE : null;
}
