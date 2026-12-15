import {
	BAN_REVIEW_KIND_TEXT,
	BAN_REVIEW_OUTCOME_TEXT,
	type BanReviewSummary,
} from "@hype/contracts/ban-reviews";
import { cn } from "@hype/ui/lib/utils";

import { StatusPill, type Tone } from "@/components/admin/kit/status-pill";
import { formatDate } from "@/lib/format";

/** Query keys of the ban review pages (vote and decide refresh all of them). */
export const BAN_REVIEWS_KEY = ["admin", "ban-reviews"] as const;

const OUTCOME_TONE: Record<string, Tone> = {
	lifted: "good",
	upheld: "bad",
	void: "neutral",
};

/** "Long ban", "Appeal" or "Unban request". */
export function KindPill({ kind }: { kind: BanReviewSummary["kind"] }) {
	return (
		<StatusPill tone={kind === "appeal" ? "accent" : "neutral"}>
			{BAN_REVIEW_KIND_TEXT[kind]}
		</StatusPill>
	);
}

/** Where the case stands: waiting for votes, or how it ended. */
export function CasePill({ review }: { review: BanReviewSummary }) {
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
export function MyVotePill({ review }: { review: BanReviewSummary }) {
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

/** The ban under review in one line: reason and how long it runs. */
export function banLength(ban: BanReviewSummary["ban"]): string {
	if (ban.permanent) {
		return "Permanent";
	}
	return ban.expiresAt ? `Until ${formatDate(ban.expiresAt)}` : "Ended";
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
			<Side
				count={review.lift}
				label="Lift the ban"
				required={review.required}
				tone="bg-success"
			/>
			<Side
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

function Side({
	label,
	count,
	required,
	tone,
}: {
	label: string;
	count: number;
	required: number;
	tone: string;
}) {
	const share = Math.min(100, Math.round((count / required) * 100));
	return (
		<div className="grid gap-1">
			<div className="flex items-baseline justify-between gap-3 text-sm">
				<span>{label}</span>
				<span className="text-muted-foreground tabular-nums">
					{count} of {required}
				</span>
			</div>
			<div
				aria-hidden
				className="h-1.5 overflow-hidden rounded-full bg-tint-strong"
			>
				<div
					className={cn("h-full rounded-full", tone)}
					style={{ width: `${share}%` }}
				/>
			</div>
		</div>
	);
}
