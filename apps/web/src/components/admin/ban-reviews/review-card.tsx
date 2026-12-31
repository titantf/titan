"use client";

import type { BanReviewSummary } from "@hype/contracts/ban-reviews";
import Link from "next/link";

import { CASE_LINK, CaseCard } from "@/components/admin/kit/case-card";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { RelativeTime } from "@/components/site/relative-time";

import { ReviewPills } from "./review-bits";
import { ReviewBody } from "./review-body";
import { reviewHref, reviewQuery } from "./use-ban-reviews";

/** A case in the list, ready to read and vote on. */
export function ReviewCard({
	review,
	root,
}: {
	review: BanReviewSummary;
	root: boolean;
}) {
	return (
		<CaseCard
			errorTitle="Couldn't load this case"
			head={(detail) => <Head review={detail ?? review} />}
			query={reviewQuery(review.id)}
		>
			{(detail) => <ReviewBody review={detail} root={root} />}
		</CaseCard>
	);
}

/** Whose ban it is, where the case stands, and how long it waits. */
function Head({ review }: { review: BanReviewSummary }) {
	return (
		<div className="grid min-w-0 gap-3">
			<ReviewPills review={review} />
			<h2 className="break-words font-semibold text-lg leading-tight">
				<Link className={CASE_LINK} href={reviewHref(review.id)}>
					Ban of {review.player.name}
				</Link>
			</h2>
			<p className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs">
				<RelativeTime date={review.createdAt} prefix="Opened" withTitle />
				{review.status === "open" ? (
					<span>
						Goes to root after{" "}
						<StaffTime date={review.dueAt} dateOnly line relative={false} />,
						and the ban stays meanwhile
					</span>
				) : (
					<RelativeTime
						date={review.decidedAt ?? review.createdAt}
						prefix="Decided"
						withTitle
					/>
				)}
			</p>
		</div>
	);
}
