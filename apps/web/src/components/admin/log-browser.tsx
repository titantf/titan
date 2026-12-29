"use client";

import {
	SERVER_LOG_SORTS,
	SERVER_LOG_STATUS_VALUES,
	type ServerLogRow,
	type ServerLogSort,
	type ServerLogStatus,
} from "@hype/contracts/admin";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import {
	keepPreviousData,
	useInfiniteQuery,
	useQuery,
} from "@tanstack/react-query";
import Link from "next/link";
import { useSearchText } from "@/components/admin/content/use-search-text";
import {
	FilterBar,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import { LoadError } from "@/components/admin/kit/load-error";
import { OnePlayerParam } from "@/components/admin/kit/one-player-filter";
import { StackCell, StackTable } from "@/components/admin/kit/stack-table";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { PlayerLink } from "@/components/social/profile-hover";
import { api } from "@/lib/api-client";
import type { CursorPage } from "@/lib/types";
import { LogUndo } from "./log-undo";
import { LogStatusBadge, TableSkeleton, When } from "./shared";
import { SimpleSelect } from "./simple-select";
import { userHref } from "./users-table";

const STATUS_OPTIONS: { label: string; value: ServerLogStatus | "all" }[] = [
	{ label: "Any status", value: "all" },
	{ label: "Optional", value: "optional" },
	{ label: "Required", value: "required" },
	{ label: "Submitted", value: "submitted" },
	{ label: "Accepted", value: "accepted" },
	{ label: "Rejected", value: "rejected" },
	{ label: "Not accepted", value: "not_accepted" },
	{ label: "None", value: "none" },
];

const SORT_OPTIONS: { label: string; value: ServerLogSort }[] = [
	{ label: "Newest", value: "newest" },
	{ label: "Oldest", value: "oldest" },
];

/** Address-bar filters (`?q&server&status&sort`); defaults stay out of it. */
const DEFAULTS = { q: "", server: "all", sort: "newest", status: "all" };

const pick = <T extends string>(value: string, values: readonly T[], or: T) =>
	values.find((v) => v === value) ?? or;

/** Who did it: their staff page, and their profile card on the name. */
function Actor({ row }: { row: ServerLogRow }) {
	const name = row.name || row.steamId || "Unknown";
	if (!row.actorId) {
		return name;
	}
	const href = userHref(row.actorId);
	return row.steamId ? (
		<PlayerLink className="hover:underline" href={href} steamId={row.steamId}>
			{name}
		</PlayerLink>
	) : (
		<Link className="hover:underline" href={href}>
			{name}
		</Link>
	);
}

/**
 * Full staff audit log (legacy serverlogs) with filters and infinite scroll.
 * Search, server, status and order live in the address bar, so a filtered
 * log can be reloaded and shared.
 */
export function LogBrowser({ actor }: { actor?: string }) {
	const [filters, setFilters] = useUrlFilters(DEFAULTS);
	const [text, setText] = useSearchText(filters.q, (q) => setFilters({ q }));
	const deferredQ = filters.q.trim();
	const hostname = filters.server;
	const status = pick<ServerLogStatus | "all">(
		filters.status,
		SERVER_LOG_STATUS_VALUES,
		"all"
	);
	const sort = pick<ServerLogSort>(filters.sort, SERVER_LOG_SORTS, "newest");

	const hosts = useQuery({
		queryFn: () =>
			api.get<{ hostnames: string[] }>("/api/admin/logs/hostnames"),
		queryKey: ["admin", "logs", "hostnames"],
		staleTime: 5 * 60_000,
	});

	const logs = useInfiniteQuery({
		getNextPageParam: (last: CursorPage<ServerLogRow>) =>
			last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		// The rows stay while the filters change, until the new ones arrive.
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<CursorPage<ServerLogRow>>("/api/admin/logs", {
				actor,
				cursor: pageParam,
				hostname: hostname === "all" ? undefined : hostname,
				limit: 50,
				q: deferredQ || undefined,
				sort: sort === "newest" ? undefined : sort,
				status: status === "all" ? undefined : status,
			}),
		queryKey: ["admin", "logs", actor, deferredQ, status, hostname, sort],
	});
	const rows = logs.data?.pages.flatMap((p) => p.items) ?? [];

	return (
		<div className="space-y-3">
			{actor ? <OnePlayerParam id={actor} param="actor" /> : null}
			<FilterBar>
				<SearchField
					label="Search logs"
					onChange={setText}
					placeholder="Search descriptions"
					value={text}
				/>
				<SimpleSelect
					aria-label="Server"
					onChange={(server) => setFilters({ server })}
					options={[
						{ label: "All servers", value: "all" },
						...(hosts.data?.hostnames ?? []).map((h) => ({
							label: h,
							value: h,
						})),
					]}
					value={hostname}
				/>
				<SimpleSelect
					aria-label="Status"
					onChange={(next) => setFilters({ status: next })}
					options={STATUS_OPTIONS}
					value={status}
				/>
				<SortSelect
					onChange={(next) => setFilters({ sort: next })}
					options={SORT_OPTIONS}
					value={sort}
				/>
			</FilterBar>
			{logs.isPending || (logs.isPlaceholderData && rows.length === 0) ? (
				<TableSkeleton rows={12} />
			) : null}
			{logs.isError && rows.length === 0 ? (
				<LoadError
					error={logs.error}
					onRetry={() => logs.refetch()}
					title="Could not load the log"
				/>
			) : null}
			{logs.isSuccess && !logs.isPlaceholderData && rows.length === 0 ? (
				<Empty className="rounded-xl bg-card">
					<EmptyHeader>
						<EmptyTitle>No logs</EmptyTitle>
						<EmptyDescription>Nothing matches these filters.</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : null}
			{rows.length > 0 ? (
				<div className="overflow-hidden rounded-xl bg-card">
					<StackTable aria-label="Staff log" stack="5xl">
						<TableHeader>
							<TableRow>
								<TableHead className="w-16">ID</TableHead>
								<TableHead className="w-36">Date</TableHead>
								<TableHead className="w-40">Staff</TableHead>
								<TableHead className="w-32">Server</TableHead>
								<TableHead>Description</TableHead>
								<TableHead>Explanation</TableHead>
								<TableHead className="w-28">Status</TableHead>
								<TableHead className="w-32">Undo</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{rows.map((r) => (
								<TableRow key={r.id}>
									<StackCell
										className="font-mono text-muted-foreground text-xs"
										label="ID"
									>
										{r.legacyId ?? r.id.slice(-6)}
									</StackCell>
									<StackCell label="Date">
										<When date={r.createdAt} />
									</StackCell>
									<StackCell
										className="max-w-40 truncate text-xs"
										label="Staff"
									>
										<Actor row={r} />
									</StackCell>
									<StackCell
										className="max-w-32 truncate font-mono text-xs"
										label="Server"
									>
										{r.hostname}
									</StackCell>
									<StackCell
										className="min-w-64 whitespace-normal break-words text-xs"
										lead
									>
										{r.message}
									</StackCell>
									<StackCell
										className="min-w-40 whitespace-normal break-words text-muted-foreground text-xs"
										label="Explanation"
									>
										{r.explanation || "None"}
									</StackCell>
									<StackCell label="Status">
										<LogStatusBadge status={r.status} />
									</StackCell>
									<StackCell>
										<LogUndo row={r} />
									</StackCell>
								</TableRow>
							))}
						</TableBody>
					</StackTable>
				</div>
			) : null}
			{logs.data ? (
				<InfiniteEnd
					count={rows.length}
					noun="log lines"
					query={logs}
					skeletonClassName="h-10 rounded-lg"
				/>
			) : null}
		</div>
	);
}
