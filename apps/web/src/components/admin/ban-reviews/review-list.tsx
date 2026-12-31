"use client";

import {
	BAN_REVIEW_KIND_TEXT,
	BAN_REVIEW_KINDS,
	BAN_REVIEW_SORTS,
	BAN_REVIEW_STATUSES,
	type BanReviewListResponse,
	type BanReviewSort,
} from "@hype/contracts/ban-reviews";
import { Button } from "@hype/ui/components/button";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ScaleIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useSearchText } from "@/components/admin/content/use-search-text";
import {
	FilterBar,
	FilterChips,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import { EmptyState } from "@/components/admin/kit/surface";
import {
	useNothingHidden,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";

import { BAN_REVIEWS_KEY } from "./review-bits";
import { ReviewCard } from "./review-card";

const FILTERS = [
	{ label: "Open", value: "open" },
	{ label: "Decided", value: "closed" },
] as const;

const KINDS = [
	{ label: "All kinds", value: "all" },
	...BAN_REVIEW_KINDS.map((value) => ({
		label: BAN_REVIEW_KIND_TEXT[value],
		value,
	})),
];

const SORTS: { label: string; value: BanReviewSort }[] = [
	{ label: "Oldest first", value: "oldest" },
	{ label: "Newest first", value: "newest" },
];

/** Address-bar filters (`?status&kind&q&sort`); defaults stay out of it. */
const DEFAULTS = { kind: "all", q: "", sort: "", status: "open" };

const pick = <T extends string>(value: string, values: readonly T[], or: T) =>
	values.find((v) => v === value) ?? or;

/** Open cases (oldest first) or the latest decided ones, for every staff member. */
export function BanReviewList({
	children,
	root,
}: {
	/** What stands below the list: hidden until the list is known (#5643). */
	children?: ReactNode;
	root: boolean;
}) {
	const [filters, setFilters, memory] = useUrlFilters(DEFAULTS);
	const status = pick(filters.status, BAN_REVIEW_STATUSES, "open");
	const kind = BAN_REVIEW_KINDS.find((k) => k === filters.kind);
	// Open cases wait longest first; decided ones show the latest first.
	const usual: BanReviewSort = status === "open" ? "oldest" : "newest";
	const sort = pick(filters.sort, BAN_REVIEW_SORTS, usual);
	const q = filters.q.trim();
	const [search, setSearch] = useSearchText(q, (next) =>
		setFilters({ q: next })
	);
	const query = useQuery({
		// The rows stay while the filters change, until the new ones arrive.
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<BanReviewListResponse>("/api/admin/ban-reviews", {
				kind,
				q: q || undefined,
				sort: sort === usual ? undefined : sort,
				status,
			}),
		queryKey: [...BAN_REVIEWS_KEY, "list", status, kind, q, sort],
	});
	const items = query.data?.items ?? [];
	useNothingHidden(
		memory,
		query.isSuccess && !query.isPlaceholderData && items.length === 0
	);
	const filtered = Boolean(q || kind);
	const showAll = () => {
		setSearch("");
		setFilters({ kind: "all", q: "" });
	};
	return (
		<div className="space-y-3">
			<FilterBar>
				<SearchField
					label="Search cases"
					onChange={setSearch}
					placeholder="Player, SteamID or ban reason"
					value={search}
				/>
				<FilterChips
					label="Cases"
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
					<EmptyState
						action={
							filtered ? (
								<Button onClick={showAll} variant="outline">
									Show all cases
								</Button>
							) : undefined
						}
						hint={emptyHint(status, filtered)}
						icon={ScaleIcon}
						title={emptyTitle(status, filtered)}
					/>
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
					{items.map((r) => (
						<li key={r.id}>
							<ReviewCard review={r} root={root} />
						</li>
					))}
				</ul>
			</QueryState>
			<div className="space-y-5 pt-2" hidden={query.isPending}>
				{children}
			</div>
		</div>
	);
}

function emptyHint(status: string, filtered: boolean) {
	if (filtered) {
		return "Try another name, SteamID or kind of case.";
	}
	return status === "open"
		? "Long bans, appeals and unban requests show up here for a staff vote."
		: "Cases appear here once a vote or root decides them.";
}

function emptyTitle(status: string, filtered: boolean) {
	if (filtered) {
		return "No case matches";
	}
	return status === "open" ? "No open cases" : "No decided cases yet";
}
