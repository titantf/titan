"use client";

import type {
	BanReviewListResponse,
	BanReviewStatus,
	BanReviewSummary,
} from "@hype/contracts/ban-reviews";
import { useQuery } from "@tanstack/react-query";
import { ScaleIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { FilterBar, FilterChips } from "@/components/admin/kit/controls";
import { Person } from "@/components/admin/kit/person";
import { EmptyState, Panel } from "@/components/admin/kit/surface";
import { QueryState, SkeletonList } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { formatDate } from "@/lib/format";

import {
	BAN_REVIEWS_KEY,
	banLength,
	CasePill,
	KindPill,
	MyVotePill,
	VoteProgress,
} from "./review-bits";

const FILTERS = [
	{ label: "Open", value: "open" },
	{ label: "Decided", value: "closed" },
] as const;

export const reviewHref = (id: string) => `/admin/ban-reviews/${id}` as Route;

/** Open cases (oldest first) or the latest decided ones, for every staff member. */
export function BanReviewList() {
	const [status, setStatus] = useState<BanReviewStatus>("open");
	const query = useQuery({
		queryFn: () =>
			api.get<BanReviewListResponse>(`/api/admin/ban-reviews?status=${status}`),
		queryKey: [...BAN_REVIEWS_KEY, "list", status],
	});
	const items = query.data?.items ?? [];
	return (
		<div className="space-y-3">
			<FilterBar>
				<FilterChips
					label="Cases"
					onChange={setStatus}
					options={FILTERS}
					value={status}
				/>
			</FilterBar>
			<QueryState
				empty={
					<EmptyState
						hint={
							status === "open"
								? "Long bans, appeals and unban requests show up here for a staff vote."
								: "Cases appear here once a vote or root decides them."
						}
						icon={ScaleIcon}
						title={status === "open" ? "No open cases" : "No decided cases yet"}
					/>
				}
				error={query.error}
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={<SkeletonList className="h-28" count={3} />}
			>
				<ul className="grid gap-3">
					{items.map((r) => (
						<li key={r.id}>
							<ReviewRow review={r} />
						</li>
					))}
				</ul>
			</QueryState>
		</div>
	);
}

function ReviewRow({ review }: { review: BanReviewSummary }) {
	const open = review.status === "open";
	return (
		<Panel className="grid gap-4 md:grid-cols-[minmax(0,1fr)_16rem] md:items-start">
			<div className="grid min-w-0 gap-3">
				<div className="flex flex-wrap items-center gap-2">
					<KindPill kind={review.kind} />
					<CasePill review={review} />
					<MyVotePill review={review} />
				</div>
				<Person
					avatar={review.player.avatar}
					id={review.player.id}
					name={review.player.name}
					sub={
						review.ban.issuedBy
							? `Banned by ${review.ban.issuedBy.name}`
							: "Ban issuer unknown"
					}
				/>
				<p className="line-clamp-2 text-sm">
					<span className="text-muted-foreground">
						{banLength(review.ban)}:{" "}
					</span>
					{review.ban.reason || "No reason given"}
				</p>
				<div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-xs">
					<RelativeTime date={review.createdAt} prefix="Opened" withTitle />
					{open ? (
						<span>Goes to root after {formatDate(review.dueAt)}</span>
					) : (
						<RelativeTime
							date={review.decidedAt ?? review.createdAt}
							prefix="Decided"
							withTitle
						/>
					)}
				</div>
			</div>
			<div className="grid gap-3">
				{open ? (
					<VoteProgress review={review} />
				) : (
					<p className="text-muted-foreground text-sm tabular-nums">
						{review.lift} to lift, {review.uphold} to keep
					</p>
				)}
				<Link
					className="w-fit rounded-md font-medium text-brand-text text-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
					href={reviewHref(review.id)}
				>
					{review.canVote ? "Open and vote" : "Open case"}
				</Link>
			</div>
		</Panel>
	);
}
