/** What the vote form holds, and what is left of a draft of it. No React. */
import { draftVersion } from "@/lib/form-draft";
import { toViewerInput } from "@/lib/utc";

import type { VoteCategory, VoteDetail } from "./types";

const WEEK_MS = 7 * 86_400_000;

/** The end as a `datetime-local` value in `zone`; a week from now when there is none. */
const endInput = (iso: string | null, zone: string): string =>
	toViewerInput(iso ?? Date.now() + WEEK_MS, zone);

const dollars = (amount: number) =>
	amount > 0 ? (amount / 100).toFixed(2) : "";
/** What the form shows before anything is typed. */
function voteFields(zone: string, initial?: VoteDetail) {
	const v = initial?.vote;
	if (!v) {
		return {
			allowMultiple: false,
			allowTickets: false,
			banner: "",
			category: "none" as VoteCategory,
			description: "",
			endsAt: endInput(null, zone),
			maxReward: "",
			minReward: "",
			noEnd: false,
			official: false,
			options: ["", ""],
			tags: [] as string[],
			title: "",
		};
	}
	return {
		allowMultiple: v.allowMultiple,
		allowTickets: v.allowVotingTickets,
		banner: v.banner,
		category: v.category,
		description: v.description,
		endsAt: endInput(v.endsAt, zone),
		maxReward: dollars(v.maxReward),
		minReward: dollars(v.minReward),
		noEnd: v.endsAt === null,
		official: v.official,
		options: initial.options.map((o) => o.text),
		tags: v.tags,
		title: v.title,
	};
}

const initialQuiz = (initial?: VoteDetail) => ({
	correct: null as number | null,
	on: Boolean(initial?.quiz),
	reward: dollars(initial?.quiz?.reward ?? 0),
});

export type QuizDraft = ReturnType<typeof initialQuiz>;

export interface VoteFormState {
	allowMultiple: boolean;
	allowTickets: boolean;
	banner: string;
	category: VoteCategory;
	description: string;
	endsAt: string;
	maxReward: string;
	minReward: string;
	noEnd: boolean;
	official: boolean;
	options: string[];
	quiz: QuizDraft;
	tags: string[];
	title: string;
}

export const initialVoteForm = (
	zone: string,
	initial?: VoteDetail
): VoteFormState => ({
	...voteFields(zone, initial),
	quiz: initialQuiz(initial),
});

/**
 * The mark of the vote an edit started from. The end is the saved one: a vote
 * without an end shows a week from now, which is another time each minute.
 */
export const voteVersion = (form: VoteFormState, initial?: VoteDetail) =>
	draftVersion({ ...form, endsAt: initial?.vote.endsAt ?? null });

/**
 * A kept draft over the form as it started. Once players voted, the options
 * and the quiz are the saved ones: the draft may be from before that.
 */
export function keptVoteForm(
	kept: Partial<VoteFormState>,
	start: VoteFormState,
	optionsLocked: boolean
): VoteFormState {
	const form = { ...start, ...kept };
	return optionsLocked
		? { ...form, options: start.options, quiz: start.quiz }
		: form;
}
