"use client";

import type { WorkshopReviewDetail } from "@hype/contracts/workshop-reviews";
import { useQuery } from "@tanstack/react-query";

import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { Panel } from "@/components/admin/kit/surface";
import { PageHeader } from "@/components/site/page-header";

import { ReviewPills } from "./review-bits";
import { ReviewBody } from "./review-body";
import { reviewQuery } from "./review-query";

/** One vote on its own page, where links and notifications lead. */
export function WorkshopReviewDetailView({
	initial,
}: {
	initial: WorkshopReviewDetail;
}) {
	const { data } = useQuery({
		...reviewQuery(initial.id),
		initialData: initial,
	});
	const review = data ?? initial;
	const { creator } = review;
	return (
		<>
			<PageHeader
				badge={<ReviewPills review={review} />}
				description={
					review.status === "open" ? (
						<>
							Opened{" "}
							<StaffTime
								date={review.createdAt}
								dateOnly
								line
								relative={false}
							/>
							. Goes to root if still open after{" "}
							<StaffTime date={review.dueAt} dateOnly line relative={false} />,
							and nothing goes live meanwhile.
						</>
					) : (
						<>
							Decided{" "}
							<StaffTime
								date={review.decidedAt ?? review.createdAt}
								dateOnly
								line
								relative={false}
							/>
							.
						</>
					)
				}
				title={review.title}
			/>
			<Panel className="grid gap-5">
				{creator ? (
					<Person
						avatar={creator.avatar}
						id={creator.id}
						name={creator.name}
						steamId={creator.steamId}
						sub="Made it"
					/>
				) : null}
				<ReviewBody review={review} votesOpen />
			</Panel>
		</>
	);
}
