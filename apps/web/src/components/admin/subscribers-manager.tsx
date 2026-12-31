"use client";

import { hasRole } from "@hype/auth/role-rank";
import {
	SUBSCRIBER_STATUSES,
	type SubscriberPage,
	type SubscriberRow,
	type SubscriberSort,
	type SubscriberStatus,
} from "@hype/contracts/staff-people";
import { Button } from "@hype/ui/components/button";
import {
	keepPreviousData,
	useInfiniteQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { CrownIcon, GiftIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { SkeletonOf } from "@/components/site/skullet";
import { api } from "@/lib/api-client";

import { useSearchText } from "./content/use-search-text";
import {
	FilterBar,
	FilterChips,
	type FilterOption,
	SearchField,
	SortSelect,
} from "./kit/controls";
import { LoadError } from "./kit/load-error";
import { EmptyState, Panel, StaffPage } from "./kit/surface";
import { useUrlFilters } from "./kit/use-url-filters";
import { RowsSkeleton } from "./people/list-states";
import {
	EMPTY_STATE,
	RENEWS_OPTIONS,
	type RenewsFilter,
	renewsOf,
	SOURCE_OPTIONS,
	type SourceFilter,
	STATUS_LABEL,
	SUBSCRIBER_DEFAULTS,
	sortOf,
	sortOptions,
	sourceOf,
	statusOf,
} from "./people/subscriber-filters";
import {
	CopySteamIds,
	EndDialog,
	SubscriberTiles,
} from "./people/subscriber-parts";
import { SubscribersTable } from "./people/subscriber-rows";
import { SimpleSelect } from "./simple-select";

const SUBSCRIBERS_KEY = ["admin", "subscribers"] as const;
const PAGE_SIZE = 25;
const MIN_QUERY_LENGTH = 2;
/** Only sets the size of the counters while they load. */
const SAMPLE_COUNTS: SubscriberPage["counts"] = {
	active: 100,
	ended: 10,
	ending: 10,
	lifetime: 100,
};

type FilterPatch = Partial<Record<keyof typeof SUBSCRIBER_DEFAULTS, string>>;

/** Search, status chips, source, renews and order of the list. */
function SubscriberFilterBar({
	text,
	onText,
	counts,
	status,
	source,
	renews,
	sort,
	setFilters,
}: {
	text: string;
	onText: (text: string) => void;
	counts: SubscriberPage["counts"] | undefined;
	status: SubscriberStatus;
	source: SourceFilter;
	renews: RenewsFilter;
	sort: SubscriberSort;
	setFilters: (patch: FilterPatch) => void;
}) {
	const chips: FilterOption<SubscriberStatus>[] = SUBSCRIBER_STATUSES.map(
		(value) => ({ count: counts?.[value], label: STATUS_LABEL[value], value })
	);
	return (
		<FilterBar>
			<SearchField
				label="Search subscribers"
				onChange={onText}
				placeholder="Name or SteamID (any format)"
				value={text}
			/>
			<FilterChips
				label="Status"
				onChange={(next) => setFilters({ status: next })}
				options={chips}
				value={status}
			/>
			<SimpleSelect
				aria-label="How they got Titan Plus"
				onChange={(next) => setFilters({ source: next === "any" ? "" : next })}
				options={SOURCE_OPTIONS}
				value={source}
			/>
			<SimpleSelect
				aria-label="Renews"
				onChange={(next) => setFilters({ renews: next === "any" ? "" : next })}
				options={RENEWS_OPTIONS}
				value={renews}
			/>
			<SortSelect
				onChange={(next) => setFilters({ sort: next })}
				options={sortOptions(status)}
				value={sort}
			/>
		</FilterBar>
	);
}

/** An empty list: nobody matches the search, or nobody has this status. */
function NoSubscribers({
	narrowed,
	status,
	onClear,
}: {
	narrowed: boolean;
	status: SubscriberStatus;
	onClear: () => void;
}) {
	return (
		<EmptyState
			action={
				narrowed ? (
					<Button onClick={onClear} variant="outline">
						Clear search and filters
					</Button>
				) : undefined
			}
			hint={
				narrowed
					? "Nobody in this list matches the search and the filters you chose."
					: EMPTY_STATE[status].hint
			}
			icon={CrownIcon}
			title={narrowed ? "No matching subscribers" : EMPTY_STATE[status].title}
		/>
	);
}

/** Subscribers: who has Titan Plus, since when, until when and how. */
export function SubscribersManager({ viewerRole }: { viewerRole: string }) {
	const isRoot = hasRole(viewerRole, "root");
	const queryClient = useQueryClient();
	const [filters, setFilters] = useUrlFilters(SUBSCRIBER_DEFAULTS);
	const [text, setText] = useSearchText(
		filters.q,
		(q) => setFilters({ q }),
		MIN_QUERY_LENGTH
	);
	const [ending, setEnding] = useState<{
		open: boolean;
		row: SubscriberRow | null;
	}>({ open: false, row: null });

	const status = statusOf(filters.status);
	const source = sourceOf(filters.source);
	const renews = renewsOf(filters.renews);
	const sort = sortOf(filters.sort);
	const query = useInfiniteQuery({
		getNextPageParam: (last: SubscriberPage) => nextPageParam(last),
		initialPageParam: 1,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<SubscriberPage>("/api/commerce/admin/subscribers", {
				limit: PAGE_SIZE,
				page: pageParam,
				q: filters.q || undefined,
				renews: renews === "any" ? undefined : renews,
				sort: sort === "ending" ? undefined : sort,
				source: source === "any" ? undefined : source,
				status,
			}),
		queryKey: [
			...SUBSCRIBERS_KEY,
			{ q: filters.q, renews, sort, source, status },
		],
	});
	const { error, isFetching, isPending, refetch } = query;
	const data = query.data?.pages[0];
	const items = uniqueItems(query.data?.pages, (row) => row.id);
	const counts = data?.counts;
	const narrowed = Boolean(filters.q) || source !== "any" || renews !== "any";

	return (
		<StaffPage
			actions={
				<>
					<CopySteamIds items={items} />
					{isRoot ? (
						<Button
							nativeButton={false}
							render={<Link href="/admin/commerce" />}
						>
							<GiftIcon />
							Grant Titan+
						</Button>
					) : null}
				</>
			}
			description="Who has Titan+, since when and until when. Staff who have it with their role are not listed."
			title="Titan+ members"
		>
			{error && !data ? null : (
				<SkeletonOf
					data={counts}
					label="Loading the counters"
					sample={SAMPLE_COUNTS}
				>
					{(value) => <SubscriberTiles counts={value} />}
				</SkeletonOf>
			)}
			<SubscriberFilterBar
				counts={counts}
				onText={setText}
				renews={renews}
				setFilters={setFilters}
				sort={sort}
				source={source}
				status={status}
				text={text}
			/>
			{isPending ? <RowsSkeleton rows={10} /> : null}
			{error && !data ? (
				<LoadError
					error={error}
					onRetry={() => refetch()}
					title="Could not load the subscribers"
				/>
			) : null}
			{data && items.length === 0 ? (
				<NoSubscribers
					narrowed={narrowed}
					onClear={() => {
						setText("");
						setFilters({ q: "", renews: "", source: "" });
					}}
					status={status}
				/>
			) : null}
			{data && items.length > 0 ? (
				<Panel
					className="transition-opacity data-[stale=true]:opacity-60"
					data-stale={isFetching}
					flush
				>
					<SubscribersTable
						items={items}
						onEnd={(row) => setEnding({ open: true, row })}
					/>
				</Panel>
			) : null}
			{data && items.length > 0 ? (
				<InfiniteEnd count={items.length} noun="subscribers" query={query} />
			) : null}
			<EndDialog
				onClose={() => setEnding((e) => ({ ...e, open: false }))}
				onDone={() =>
					queryClient.invalidateQueries({ queryKey: SUBSCRIBERS_KEY })
				}
				open={ending.open}
				row={ending.row}
			/>
		</StaffPage>
	);
}
