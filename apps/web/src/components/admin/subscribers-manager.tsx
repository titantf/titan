"use client";

import { hasRole } from "@hype/auth/role-rank";
import type {
	SubscriberPage,
	SubscriberRow,
	SubscriberSort,
	SubscriberStatus,
} from "@hype/contracts/staff-people";
import { SUBSCRIBER_STATUSES } from "@hype/contracts/staff-people";
import { Button } from "@hype/ui/components/button";
import {
	keepPreviousData,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { CrownIcon, GiftIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api-client";
import type { FilterOption } from "./kit/controls";
import {
	FilterBar,
	FilterChips,
	Pager,
	SearchField,
	SortSelect,
} from "./kit/controls";
import { EmptyState, Panel, StaffPage } from "./kit/surface";
import { pageOf, useUrlFilters } from "./kit/use-url-filters";
import { LoadError, RowsSkeleton } from "./people/list-states";
import type { RenewsFilter, SourceFilter } from "./people/subscriber-filters";
import {
	EMPTY_STATE,
	RENEWS_OPTIONS,
	renewsOf,
	SOURCE_OPTIONS,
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
	const [text, setText] = useState(filters.q);
	const [ending, setEnding] = useState<{
		open: boolean;
		row: SubscriberRow | null;
	}>({ open: false, row: null });
	const typed = useDebouncedValue(text.trim(), 300);
	const q = typed.length >= MIN_QUERY_LENGTH ? typed : "";
	// Only a settled keystroke writes the address; the filters change
	// identity on every navigation and must not re-run this.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		if (q !== filters.q) {
			setFilters({ q });
		}
	}, [q]);

	const status = statusOf(filters.status);
	const source = sourceOf(filters.source);
	const renews = renewsOf(filters.renews);
	const sort = sortOf(filters.sort);
	const page = pageOf(filters.page);
	const { data, isPending, error, refetch, isFetching } = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<SubscriberPage>("/api/commerce/admin/subscribers", {
				limit: PAGE_SIZE,
				page,
				q: filters.q || undefined,
				renews: renews === "any" ? undefined : renews,
				sort: sort === "ending" ? undefined : sort,
				source: source === "any" ? undefined : source,
				status,
			}),
		queryKey: [
			...SUBSCRIBERS_KEY,
			{ page, q: filters.q, renews, sort, source, status },
		],
	});
	const counts = data?.counts;
	const narrowed = Boolean(filters.q) || source !== "any" || renews !== "any";

	return (
		<StaffPage
			actions={
				<>
					<CopySteamIds items={data?.items ?? []} />
					{isRoot ? (
						<Button
							nativeButton={false}
							render={<Link href="/admin/commerce" />}
						>
							<GiftIcon />
							Grant Titan Plus
						</Button>
					) : null}
				</>
			}
			description="Players with Titan Plus: since when, until when and how they got it. Staff who only have it with their role are not listed."
			title="Subscribers"
		>
			{counts ? <SubscriberTiles counts={counts} /> : null}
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
			{data && data.items.length === 0 ? (
				<NoSubscribers
					narrowed={narrowed}
					onClear={() => {
						setText("");
						setFilters({ q: "", renews: "", source: "" });
					}}
					status={status}
				/>
			) : null}
			{data && data.items.length > 0 ? (
				<Panel
					className="transition-opacity data-[stale=true]:opacity-60"
					data-stale={isFetching}
					flush
				>
					<SubscribersTable
						items={data.items}
						onEnd={isRoot ? (row) => setEnding({ open: true, row }) : undefined}
					/>
				</Panel>
			) : null}
			{data ? (
				<Pager
					limit={data.limit}
					noun="subscriber"
					onPage={(next) => setFilters({ page: String(next) })}
					page={data.page}
					pages={data.pages}
					total={data.total}
				/>
			) : null}
			{isRoot ? (
				<EndDialog
					onClose={() => setEnding((e) => ({ ...e, open: false }))}
					onDone={() =>
						queryClient.invalidateQueries({ queryKey: SUBSCRIBERS_KEY })
					}
					open={ending.open}
					row={ending.row}
				/>
			) : null}
		</StaffPage>
	);
}
