"use client";

import type {
	WorkshopReviewDecideInput,
	WorkshopReviewDetail,
	WorkshopReviewVoteInput,
} from "@hype/contracts/workshop-reviews";

import {
	AnswerForm,
	type AnswerText,
	useReasonDraft,
} from "@/components/admin/kit/answer-form";
import { useStaffAnswer } from "@/components/admin/kit/use-staff-answer";
import { MISSION_SUBMISSIONS_KEY } from "@/components/admin/mission-submissions/submission-queries";

import { WORKSHOP_REVIEWS_KEY } from "./review-bits";

/** The reason belongs to the version of the work it was written about. */
const aboutOf = (review: WorkshopReviewDetail, path: "decide" | "vote") =>
	`workshop-review:${review.id}:${review.revision}:${path}`;

/** Sends a vote or a decision, then shows where the vote stands now. */
function useAnswer<
	Body extends WorkshopReviewDecideInput | WorkshopReviewVoteInput,
>(
	review: WorkshopReviewDetail,
	path: "decide" | "vote",
	done: (next: WorkshopReviewDetail) => string
) {
	return useStaffAnswer<Body, WorkshopReviewDetail>({
		detailKey: [...WORKSHOP_REVIEWS_KEY, "detail", review.id],
		done,
		path: `/api/admin/workshop-reviews/${review.id}/${path}`,
		refresh: [
			[...WORKSHOP_REVIEWS_KEY, "list"],
			// A decided mission leaves the pending ones of Mission reviews.
			...(review.kind === "mission" ? [MISSION_SUBMISSIONS_KEY] : []),
		],
	});
}

const VOTE_TEXT: AnswerText = {
	accept: "It goes live by itself as soon as enough staff accept it.",
	busy: "Voting…",
	decline: "It does not go live. Its creator is told.",
	hint: "Your vote and reason are shown to every staff member. You cannot change it later.",
	label: "Your vote",
	submit: "Send vote",
};

export function VoteForm({ review }: { review: WorkshopReviewDetail }) {
	const why = useReasonDraft(aboutOf(review, "vote"));
	const vote = useAnswer<WorkshopReviewVoteInput>(review, "vote", (next) => {
		why.clear();
		return next.status === "closed"
			? "Vote counted. Your vote decided it."
			: "Vote counted.";
	});
	return (
		<AnswerForm
			blocked={review.blocked}
			onAnswer={(choice, reason) =>
				vote.mutate({ choice, reason, revision: review.revision })
			}
			pending={vote.isPending}
			reason={why}
			text={VOTE_TEXT}
		/>
	);
}

const DECIDE_TEXT: AnswerText = {
	accept: "It goes live now.",
	busy: "Deciding…",
	decline: "It does not go live. Its creator is told.",
	hint: "The staff vote did not decide it in time. Every staff member gets an inbox notification with your reason.",
	label: "Decide as root",
	submit: "Decide",
};

/** Root ends a vote that ran out of time, or that nobody may vote on. */
export function DecideForm({ review }: { review: WorkshopReviewDetail }) {
	const why = useReasonDraft(aboutOf(review, "decide"));
	const decide = useAnswer<WorkshopReviewDecideInput>(
		review,
		"decide",
		(next) => {
			why.clear();
			return next.outcome === "accepted"
				? "Accepted. Staff were told."
				: "Declined. Staff were told.";
		}
	);
	return (
		<AnswerForm
			blocked={review.blocked}
			onAnswer={(choice, reason) =>
				decide.mutate({
					outcome: choice === "accept" ? "accepted" : "declined",
					reason,
					revision: review.revision,
				})
			}
			pending={decide.isPending}
			reason={why}
			text={DECIDE_TEXT}
		/>
	);
}
