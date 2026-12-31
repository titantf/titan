"use client";

import {
	STAFF_VOTE_STATUSES,
	type StaffVoteSort,
} from "@hype/contracts/staff-votes";
import {
	WORKSHOP_REVIEW_KIND_TEXT,
	WORKSHOP_REVIEW_KINDS,
	WORKSHOP_REVIEW_SORTS,
	type WorkshopReviewListResponse,
} from "@hype/contracts/workshop-reviews";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { VoteIcon } from "lucide-react";

import { useSearchText } from "@/components/admin/content/use-search-text";
import {
	FilterBar,
	FilterChips,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import { EmptyState } from "@/components/admin/kit/surface";
import {
	IN_PLACE,
	useNothingHidden,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";

import { WORKSHOP_REVIEWS_KEY } from "./review-bits";
import { ReviewCard } from "./review-card";

const FILTERS = [
	{ label: "Open", value: "open" },
	{ label: "Decided", value: "closed" },
] as const;

const KINDS = [
	{ label: "All kinds", value: "all" },
	...WORKSHOP_REVIEW_KINDS.map((value) => ({
		label: WORKSHOP_REVIEW_KIND_TEXT[value],
		value,
	})),
];

const SORTS: { label: string; value: StaffVoteSort }[] = [
	{ label: "Oldest first", value: "oldest" },
	{ label: "Newest first", value: "newest" },
];

/** Address-bar filters; defaults stay out of it. */
const DEFAULTS = { kind: "all", q: "", sort: "", status: "open" };

const EMPTY = {
	closed: {
		hint: "Votes appear here once staff or root decide them.",
		title: "No decided votes yet",
	},
	filtered: {
		hint: "Try another title, creator or kind.",
		title: "No vote matches",
	},
	open: {
		hint: "New Workshop submissions, missions and balance changes show up here for a staff vote.",
		title: "No open votes",
	},
};

/** Open votes (oldest first) or the latest decided ones, for every staff member. */
export function WorkshopReviewList() {
	const [filters, setFilters, memory] = useUrlFilters(DEFAULTS, IN_PLACE);
	const status =
		STAFF_VOTE_STATUSES.find((s) => s === filters.status) ?? "open";
	const kind = WORKSHOP_REVIEW_KINDS.find((k) => k === filters.kind);
	// Open votes wait longest first; decided ones show the latest first.
	const usual: StaffVoteSort = status === "open" ? "oldest" : "newest";
	const sort = WORKSHOP_REVIEW_SORTS.find((s) => s === filters.sort) ?? usual;
	const q = filters.q.trim();
	const [search, setSearch] = useSearchText(q, (next) =>
		setFilters({ q: next })
	);
	const query = useQuery({
		// The rows stay while the filters change, until the new ones arrive.
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<WorkshopReviewListResponse>("/api/admin/workshop-reviews", {
				kind,
				q: q || undefined,
				sort,
				status,
			}),
		queryKey: [...WORKSHOP_REVIEWS_KEY, "list", status, kind, q, sort],
	});
	const items = query.data?.items ?? [];
	useNothingHidden(
		memory,
		query.isSuccess && !query.isPlaceholderData && items.length === 0
	);
	const empty = EMPTY[q || kind ? "filtered" : status];
	return (
		<div className="space-y-3">
			<FilterBar>
				<SearchField
					label="Search votes"
					onChange={setSearch}
					placeholder="Title or creator"
					value={search}
				/>
				<FilterChips
					label="Votes"
					onChange={(next) => setFilters({ sort: "", status: next })}
					options={FILTERS}
					value={status}
				/>
				<FilterChips
					label="Kind"
					onChange={(next) => setFilters({ kind: next })}
					options={KINDS}
					value={kind ?? "all"}
				/>
				<SortSelect
					label="Order"
					onChange={(next) => setFilters({ sort: next === usual ? "" : next })}
					options={SORTS}
					value={sort}
				/>
			</FilterBar>
			<QueryState
				empty={
					<EmptyState hint={empty.hint} icon={VoteIcon} title={empty.title} />
				}
				error={firstLoadError(query)}
				isEmpty={items.length === 0}
				loading={
					query.isPending || (query.isPlaceholderData && items.length === 0)
				}
				onRetry={query.refetch}
				skeleton={<SkeletonList className="h-96" count={2} />}
			>
				<ul className="grid gap-3">
					{items.map((review) => (
						<li key={review.id}>
							<ReviewCard review={review} />
						</li>
					))}
				</ul>
			</QueryState>
		</div>
	);
}
