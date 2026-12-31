import {
	BAN_REVIEW_KIND_TEXT,
	BAN_REVIEW_OUTCOME_TEXT,
	type BanReviewSummary,
} from "@hype/contracts/ban-reviews";
import { cn } from "@hype/ui/lib/utils";

import { StaffTime } from "@/components/admin/kit/staff-time";
import { VoteSide } from "@/components/admin/kit/staff-vote";
import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";

/** Query keys of the ban review pages (vote and decide refresh all of them). */
export const BAN_REVIEWS_KEY = ["admin", "ban-reviews"] as const;

const OUTCOME_TONE: Record<string, Tone> = {
	lifted: "good",
	upheld: "bad",
	void: "neutral",
};

/** "Long ban", "Appeal" or "Unban request". */
function KindPill({ kind }: { kind: BanReviewSummary["kind"] }) {
	return (
		<StatusPill tone={kind === "appeal" ? "accent" : "neutral"}>
			{BAN_REVIEW_KIND_TEXT[kind]}
		</StatusPill>
	);
}

/** Where the case stands: waiting for votes, or how it ended. */
function CasePill({ review }: { review: BanReviewSummary }) {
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
			{BAN_REVIEW_OUTCOME_TEXT[outcome]}
			{review.override ? " by root" : ""}
		</StatusPill>
	);
}

/** "Your vote: lift", "Your vote needed" or nothing. */
function MyVotePill({ review }: { review: BanReviewSummary }) {
	if (review.myVote) {
		return (
			<StatusPill tone="neutral">
				You voted {review.myVote === "lift" ? "lift" : "keep"}
			</StatusPill>
		);
	}
	return review.canVote ? (
		<StatusPill dot tone="wait">
			Your vote needed
		</StatusPill>
	) : null;
}

/** What kind of case it is, where it stands, and the viewer's part in it. */
export function ReviewPills({ review }: { review: BanReviewSummary }) {
	return (
		<span className="flex flex-wrap items-center gap-2">
			<KindPill kind={review.kind} />
			<CasePill review={review} />
			<MyVotePill review={review} />
		</span>
	);
}

/** How long the ban under review runs. */
export function BanLength({ ban }: { ban: BanReviewSummary["ban"] }) {
	if (ban.permanent) {
		return "Permanent";
	}
	return ban.expiresAt ? (
		<>
			Until <StaffTime date={ban.expiresAt} dateOnly line relative={false} />
		</>
	) : (
		"Ended"
	);
}

/**
 * Both sides of the vote against the number each needs. The first side to
 * reach `required` decides the case.
 */
export function VoteProgress({
	review,
	className,
}: {
	review: BanReviewSummary;
	className?: string;
}) {
	if (review.required === 0) {
		return (
			<p className={cn("text-muted-foreground text-sm", className)}>
				No other staff member may vote on this case, so root decides.
			</p>
		);
	}
	return (
		<div className={cn("grid gap-2", className)}>
			<VoteSide
				count={review.lift}
				label="Lift the ban"
				required={review.required}
				tone="bg-success"
			/>
			<VoteSide
				count={review.uphold}
				label="Keep the ban"
				required={review.required}
				tone="bg-destructive"
			/>
			<p className="text-muted-foreground text-xs">
				{review.required} of {review.eligible} voters decide it.
			</p>
		</div>
	);
}
