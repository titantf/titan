"use client";

import type { ChemistryAdminRow } from "@hype/contracts/chemistry";
import { CHEMISTRY_RUN_SORTS } from "@hype/contracts/staff-list-options";
import {
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";

import { useSearchText } from "@/components/admin/content/use-search-text";
import {
	FilterBar,
	FilterChips,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import { StackCell, StackTable } from "@/components/admin/kit/stack-table";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { ColouredText } from "@/components/name-tags/coloured-text";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { qualityTextColor } from "@/lib/name-color";
import { formatViewerDate } from "@/lib/utc";

const STATUSES = [
	{ label: "All", value: "all" },
	{ label: "Active", value: "active" },
	{ label: "Completed", value: "completed" },
	{ label: "Abandoned", value: "abandoned" },
];
// Kept in the address; a module constant, as useUrlFilters wants it stable.
const DEFAULTS = { q: "", sort: "newest", status: "all" };

interface Page {
	items: ChemistryAdminRow[];
	page: number;
	pages: number;
	total: number;
}

/** "Active" for "active". */
const statusLabel = (status: string) =>
	STATUSES.find((option) => option.value === status)?.label ?? status;

/** Staff, read only: every Chemistry Set run, with search, status and sort. */
export function AdminRuns() {
	const [filters, setFilters] = useUrlFilters(DEFAULTS);
	const [text, setText] = useSearchText(filters.q, (next) =>
		setFilters({ q: next })
	);
	const pick = (options: readonly { value: string }[], value: string) =>
		options.find((o) => o.value === value)?.value ?? options[0]?.value ?? "";
	const status = pick(STATUSES, filters.status);
	const sort = pick(CHEMISTRY_RUN_SORTS, filters.sort);
	const { q } = filters;
	const query = useInfiniteQuery({
		getNextPageParam: (last: Page) => nextPageParam(last),
		initialPageParam: 1,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<Page>("/api/chemistry/admin/sets", {
				page: pageParam,
				q,
				sort,
				status,
			}),
		queryKey: ["chemistry", "admin", status, sort, q],
	});
	const rows = uniqueItems(query.data?.pages, (row) => row.id);
	const narrowed = q !== "" || status !== "all";
	return (
		<div className="space-y-3">
			<FilterBar>
				<SearchField
					label="Search sets"
					onChange={setText}
					placeholder="Player name, SteamID or rarity"
					value={text}
				/>
				<FilterChips
					label="Status"
					onChange={(next) => setFilters({ status: next })}
					options={STATUSES}
					value={status}
				/>
				<SortSelect<string>
					onChange={(next) => setFilters({ sort: next })}
					options={CHEMISTRY_RUN_SORTS}
					value={sort}
				/>
			</FilterBar>
			{query.error && !query.data ? (
				<QueryError error={query.error} onRetry={() => query.refetch()} />
			) : (
				<StackTable stack="3xl">
					<TableHeader>
						<TableRow>
							<TableHead>Player</TableHead>
							<TableHead>Set</TableHead>
							<TableHead>Progress</TableHead>
							<TableHead>Status</TableHead>
							<TableHead>Started</TableHead>
							<TableHead>Ended</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{rows.map((row) => (
							<TableRow key={row.id}>
								<StackCell lead>
									{row.player.name}
									<span className="block text-muted-foreground text-xs">
										{row.player.steamId}
									</span>
								</StackCell>
								<StackCell label="Set">
									<span style={{ color: qualityTextColor(row.rarity) }}>
										{row.rarity}
									</span>{" "}
									<ColouredText text={row.target.name} />
								</StackCell>
								<StackCell className="tabular-nums" label="Progress">
									{row.added} of {row.needed}
								</StackCell>
								<StackCell label="Status">{statusLabel(row.status)}</StackCell>
								<StackCell label="Started">
									{formatViewerDate(row.startedAt)}
								</StackCell>
								<StackCell label="Ended">
									{formatViewerDate(row.endedAt)}
								</StackCell>
							</TableRow>
						))}
					</TableBody>
				</StackTable>
			)}
			{query.data && rows.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					{narrowed ? "No set matches these filters." : "No sets yet."}
				</p>
			) : null}
			<InfiniteEnd
				count={rows.length}
				noun="sets"
				query={query}
				skeletonClassName="h-12 rounded-lg"
			/>
		</div>
	);
}
