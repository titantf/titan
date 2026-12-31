"use client";

// The lists of /admin/titanium/requests and /admin/sponsorships/orders (#1629):
// newest first, endless. Filters stay in the address bar; on a phone they open
// in a sheet from the bottom.
import type { SectionListRow } from "@hype/contracts/support-sections";
import { Button } from "@hype/ui/components/button";
import { InboxIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";

import {
	SORT_OPTIONS,
	STATUS_CHIPS,
	statusTone,
	statusWords,
} from "@/components/admin/bug-reports/bug-report-text";
import { useSearchText } from "@/components/admin/content/use-search-text";
import {
	FilterChips,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState } from "@/components/admin/kit/surface";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { FiltersButton } from "@/components/site/filters-button";
import { InfiniteEnd } from "@/components/site/infinite-list";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";

import { emptyRequests } from "./request-text";
import {
	REQUEST_SECTIONS,
	type RequestFilters,
	type RequestSection,
	type SetRequestFilters,
	useRequestFilters,
	useRequestList,
} from "./use-requests";

/* The phone's filter sheet is a chunk of its own, loaded on first open. */
const FilterSheet = dynamic(
	() => import("@/components/site/filter-sheet").then((m) => m.FilterSheet),
	{ ssr: false }
);

interface ControlProps {
	filters: RequestFilters;
	setFilters: SetRequestFilters;
}

function FilterControls({ filters, setFilters }: ControlProps) {
	return (
		<div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
			<FilterChips
				label="Status"
				onChange={(next) => setFilters({ status: next })}
				options={STATUS_CHIPS}
				value={filters.status}
			/>
			<SortSelect
				onChange={(next) => setFilters({ sort: next })}
				options={SORT_OPTIONS}
				value={filters.sort}
			/>
		</div>
	);
}

function PhoneFilters({ noun, ...props }: ControlProps & { noun: string }) {
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	const active = props.filters.status === "open" ? 0 : 1;
	return (
		<>
			<FiltersButton
				active={active}
				className="sm:hidden"
				onClick={() => setOpen(true)}
			/>
			{mounted ? (
				<FilterSheet
					canClear={active > 0}
					onClear={() => props.setFilters({ status: "" })}
					onOpenChange={setOpen}
					open={open}
					showLabel={`Show ${noun}`}
				>
					<div className="pb-2">
						<FilterControls {...props} />
					</div>
				</FilterSheet>
			) : null}
		</>
	);
}

const COLUMNS =
	"sm:grid sm:grid-cols-[minmax(0,2.4fr)_minmax(0,1.3fr)_9rem] sm:items-center sm:gap-4";
const quiet = "text-muted-foreground";

function Row({ path, row }: { path: string; row: SectionListRow }) {
	return (
		<Link
			className={`flex flex-col gap-2 rounded-xl px-3 py-3 outline-none transition-colors hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring ${COLUMNS}`}
			href={`${path}/${row.number}` as Route}
		>
			<span className="grid min-w-0 gap-0.5">
				<span className="wrap-anywhere font-medium text-sm">
					<span className={`${quiet} tabular-nums`}>#{row.number}</span>{" "}
					{row.subject}
				</span>
				<span className={`text-xs ${quiet}`}>
					{row.category} ·{" "}
					<StaffTime date={row.lastReplyAt ?? row.createdAt} line />
				</span>
			</span>
			<Person
				avatar={row.player.avatar}
				name={row.player.name}
				size="sm"
				steamId={row.player.steamId}
			/>
			<span>
				<StatusPill tone={statusTone(row.status)}>
					{statusWords(row.status)}
				</StatusPill>
			</span>
		</Link>
	);
}

/** The requests of one section with their filters, newest first. */
export function RequestList({ section }: { section: RequestSection }) {
	const { noun, path } = REQUEST_SECTIONS[section];
	const [filters, setFilters] = useRequestFilters();
	const [search, setSearch] = useSearchText(filters.q ?? "", (next) =>
		setFilters({ q: next })
	);
	const { items, query } = useRequestList(section, filters);
	const { action, hint, title } = emptyRequests(
		REQUEST_SECTIONS[section],
		filters
	);
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center gap-2">
				<SearchField
					label={`Search ${noun}`}
					onChange={setSearch}
					placeholder="Subject or #number"
					value={search}
				/>
				<PhoneFilters filters={filters} noun={noun} setFilters={setFilters} />
			</div>
			<div className="hidden sm:block">
				<FilterControls filters={filters} setFilters={setFilters} />
			</div>
			<QueryState
				empty={
					<EmptyState
						action={
							action ? (
								<Button
									onClick={() => {
										if (action.patch.q === "") {
											setSearch("");
										}
										setFilters(action.patch);
									}}
									variant="outline"
								>
									{action.label}
								</Button>
							) : undefined
						}
						hint={hint}
						icon={InboxIcon}
						title={title}
					/>
				}
				error={firstLoadError(query)}
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={<SkeletonList className="h-16" count={6} />}
			>
				<div aria-hidden className={`hidden px-3 text-xs ${quiet} ${COLUMNS}`}>
					<span>Subject</span>
					<span>Player</span>
					<span>Status</span>
				</div>
				<ul className="grid grid-cols-1 gap-1">
					{items.map((row) => (
						<li key={row.number}>
							<Row path={path} row={row} />
						</li>
					))}
				</ul>
			</QueryState>
			<InfiniteEnd
				count={items.length}
				noun={noun}
				query={query}
				skeletonClassName="h-16 rounded-xl"
			/>
		</div>
	);
}
