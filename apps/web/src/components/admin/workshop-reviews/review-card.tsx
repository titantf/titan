"use client";

import type { WorkshopReviewSummary } from "@hype/contracts/workshop-reviews";
import Link from "next/link";

import { CASE_LINK, CaseCard } from "@/components/admin/kit/case-card";
import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { RelativeTime } from "@/components/site/relative-time";

import { ReviewPills } from "./review-bits";
import { ReviewBody } from "./review-body";
import { reviewQuery } from "./review-query";
import { workshopReviewHref } from "./workshop-reviews-nav";

/** A vote in the list, ready to read and answer. */
export function ReviewCard({ review }: { review: WorkshopReviewSummary }) {
	return (
		<CaseCard
			errorTitle="Couldn't load this vote"
			head={(detail) => <Head review={detail ?? review} />}
			query={reviewQuery(review.id)}
		>
			{(detail) => <ReviewBody review={detail} />}
		</CaseCard>
	);
}

/** What it is, who made it, and how long it waits. */
function Head({ review }: { review: WorkshopReviewSummary }) {
	const { creator } = review;
	return (
		<div className="grid min-w-0 gap-3">
			<ReviewPills review={review} />
			<h2 className="break-words font-semibold text-lg leading-tight">
				<Link className={CASE_LINK} href={workshopReviewHref(review.id)}>
					{review.title}
				</Link>
			</h2>
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-muted-foreground text-xs">
				{creator ? (
					<Person
						avatar={creator.avatar}
						className="text-foreground text-sm"
						id={creator.id}
						name={creator.name}
						size="sm"
						steamId={creator.steamId}
					/>
				) : null}
				<RelativeTime date={review.createdAt} prefix="Opened" withTitle />
				{review.status === "open" ? (
					<span>
						Goes to root after{" "}
						<StaffTime date={review.dueAt} dateOnly line relative={false} />
					</span>
				) : (
					<RelativeTime
						date={review.decidedAt ?? review.createdAt}
						prefix="Decided"
						withTitle
					/>
				)}
			</div>
		</div>
	);
}
