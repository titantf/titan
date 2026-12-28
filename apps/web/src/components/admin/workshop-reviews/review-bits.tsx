import {
	WORKSHOP_REVIEW_KIND_TEXT,
	WORKSHOP_REVIEW_OUTCOME_TEXT,
	type WorkshopReviewOutcome,
} from "@hype/contracts/workshop-review-text";
import type { WorkshopReviewSummary } from "@hype/contracts/workshop-reviews";
import { cn } from "@hype/ui/lib/utils";

import { VoteSide } from "@/components/admin/kit/staff-vote";
import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";

/** Query keys of the Workshop review pages (a vote refreshes all of them). */
export const WORKSHOP_REVIEWS_KEY = ["admin", "workshop-reviews"] as const;

const OUTCOME_TONE: Record<WorkshopReviewOutcome, Tone> = {
	accepted: "good",
	declined: "bad",
	void: "neutral",
};

/** What is voted on, where the vote stands, and what the viewer has to do. */
export function ReviewPills({ review }: { review: WorkshopReviewSummary }) {
	return (
		<span className="flex flex-wrap items-center gap-2">
			<StatusPill tone="neutral">
				{WORKSHOP_REVIEW_KIND_TEXT[review.kind]}
			</StatusPill>
			<StandPill review={review} />
			<ViewerPill review={review} />
		</span>
	);
}

/** Waiting for votes, or how it ended. */
function StandPill({ review }: { review: WorkshopReviewSummary }) {
	if (review.status === "open") {
		return (
			<StatusPill dot tone="wait">
				{review.required === 0 ? "Waiting for root" : "Voting"}
			</StatusPill>
		);
	}
	const outcome = review.outcome ?? "void";
	return (
		<StatusPill tone={OUTCOME_TONE[outcome]}>
			{WORKSHOP_REVIEW_OUTCOME_TEXT[outcome]}
			{review.override ? " by root" : ""}
		</StatusPill>
	);
}

/** "Yours", "You voted accept", "Your vote needed" or nothing. */
function ViewerPill({ review }: { review: WorkshopReviewSummary }) {
	if (review.mine) {
		return <StatusPill tone="accent">Yours</StatusPill>;
	}
	if (review.myVote) {
		return <StatusPill tone="neutral">You voted {review.myVote}</StatusPill>;
	}
	return review.canVote ? (
		<StatusPill dot tone="wait">
			Your vote needed
		</StatusPill>
	) : null;
}

/**
 * Both sides of the vote against the number each needs. The first side to
 * reach `required` decides it.
 */
export function VoteProgress({
	review,
	className,
}: {
	review: WorkshopReviewSummary;
	className?: string;
}) {
	const { accept, decline, eligible, required } = review;
	if (required === 0) {
		return (
			<p className={cn("text-muted-foreground text-sm", className)}>
				No staff member may vote on this, so root decides.
			</p>
		);
	}
	return (
		<div className={cn("grid gap-2", className)}>
			<VoteSide
				count={accept}
				label="Accept"
				required={required}
				tone="bg-success"
			/>
			<VoteSide
				count={decline}
				label="Decline"
				required={required}
				tone="bg-destructive"
			/>
			<p className="text-muted-foreground text-xs">
				{required} of {eligible} voters decide it.
			</p>
		</div>
	);
}
