"use client";

// The list of /admin/reports (#1629): players, posts, comments, threads,
// contracts and trades that were reported, newest first, endless. One that is
// not closed is a card to read and answer in place (#2002). Filters
// stay in the address bar; on a phone they open in a sheet from the bottom.
import type { ReportRow } from "@hype/contracts/admin-reports";
import type { BugReportPerson } from "@hype/contracts/bug-reports";
import { ticketCategoryLabel } from "@hype/contracts/support";
import { Button } from "@hype/ui/components/button";
import { OptionSelect } from "@hype/ui/components/option-select";
import { FlagIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";

import { ReporterFilter } from "@/components/admin/bug-reports/bug-report-list";
import {
	SORT_OPTIONS,
	STATUS_CHIPS,
	statusTone,
	statusWords,
} from "@/components/admin/bug-reports/bug-report-text";
import { useSearchText } from "@/components/admin/content/use-search-text";
import {
	FilterChips,
	FilterReset,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState } from "@/components/admin/kit/surface";
import { useNothingHidden } from "@/components/admin/kit/use-url-filters";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { FiltersButton } from "@/components/site/filters-button";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { QueryState, SkeletonList } from "@/components/site/query-state";

import { ReportCard } from "./report-card";
import {
	aboutWords,
	activeFilters,
	CATEGORY_OPTIONS,
	emptyReports,
	type ReportFilters,
	reportHref,
} from "./report-text";
import {
	type SetReportFilters,
	useReportFilters,
	useReportList,
} from "./use-reports";

/* The phone's filter sheet is a chunk of its own, loaded on first open. */
const FilterSheet = dynamic(
	() => import("@/components/site/filter-sheet").then((m) => m.FilterSheet),
	{ ssr: false }
);

const CLEARED = { category: "", reporter: "", status: "" };

interface ControlProps {
	filters: ReportFilters;
	reporter: BugReportPerson | null;
	setFilters: SetReportFilters;
}

/** Status, category, reporter and sort. */
function FilterControls({ filters, setFilters, reporter }: ControlProps) {
	return (
		<div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
			<FilterChips
				label="Status"
				onChange={(next) => setFilters({ status: next })}
				options={STATUS_CHIPS}
				value={filters.status}
			/>
			<OptionSelect
				aria-label="Category"
				className="sm:w-44"
				onValueChange={(next) => setFilters({ category: next })}
				options={CATEGORY_OPTIONS}
				value={filters.category ?? ""}
			/>
			<ReporterFilter
				picked={reporter}
				reporter={filters.reporter}
				setFilters={setFilters}
			/>
			<SortSelect
				onChange={(next) => setFilters({ sort: next })}
				options={SORT_OPTIONS}
				value={filters.sort}
			/>
		</div>
	);
}

function PhoneFilters(props: ControlProps) {
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	const active = activeFilters(props.filters);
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
					onClear={() => props.setFilters(CLEARED)}
					onOpenChange={setOpen}
					open={open}
					showLabel="Show reports"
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
	"sm:grid sm:grid-cols-[minmax(0,2.4fr)_minmax(0,1.3fr)_minmax(0,1.2fr)_7.5rem] sm:items-center sm:gap-4";

const quiet = "text-muted-foreground";

/** A closed report: a line that opens its page. */
function Row({ row }: { row: ReportRow }) {
	const about = aboutWords(row.about);
	return (
		<Link
			className={`flex flex-col gap-2 rounded-xl bg-card px-4 py-3 outline-none transition-colors hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring ${COLUMNS}`}
			href={reportHref(row.number)}
		>
			<span className="grid min-w-0 gap-0.5">
				<span className="wrap-anywhere font-medium text-sm">
					<span className={`${quiet} tabular-nums`}>#{row.number}</span>{" "}
					{row.subject}
				</span>
				<span className={`text-xs ${quiet}`}>
					{ticketCategoryLabel(row.category)} ·{" "}
					<StaffTime
						className="inline-block align-top"
						date={row.lastReplyAt ?? row.createdAt}
					/>
				</span>
			</span>
			<Person
				avatar={row.reporter.avatar}
				name={row.reporter.name}
				size="sm"
				steamId={row.reporter.steamId}
			/>
			<span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:contents">
				<span className={about ? "truncate" : `truncate ${quiet}`}>
					<span className={`sm:hidden ${quiet}`}>About: </span>
					{about ?? "Not named"}
				</span>
				<span>
					<StatusPill tone={statusTone(row.status)}>
						{statusWords(row.status)}
					</StatusPill>
				</span>
			</span>
		</Link>
	);
}

/** Player and content reports with their filters, newest first. */
export function ReportList({ viewerId }: { viewerId: string }) {
	const [filters, setFilters, memory] = useReportFilters();
	const [search, setSearch] = useSearchText(filters.q ?? "", (next) =>
		setFilters({ q: next })
	);
	const { items, query, reporter } = useReportList(filters);
	useNothingHidden(
		memory,
		query.isSuccess && !query.isPlaceholderData && items.length === 0
	);
	const controls = { filters, reporter, setFilters };
	const { action, hint, title } = emptyReports(filters);
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center gap-2">
				<SearchField
					label="Search reports"
					onChange={setSearch}
					placeholder="Subject, category or #number"
					value={search}
				/>
				<PhoneFilters {...controls} />
				{/* On a phone the sheet clears them. */}
				<div className="hidden sm:contents">
					<FilterReset />
				</div>
			</div>
			<div className="hidden sm:block">
				<FilterControls {...controls} />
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
						icon={FlagIcon}
						title={title}
					/>
				}
				error={query.error}
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={<SkeletonList className="h-96" count={2} />}
			>
				<ul className="grid grid-cols-1 gap-3">
					{items.map((row) => (
						<li key={row.number}>
							{row.status === 0 ? (
								<Row row={row} />
							) : (
								<ReportCard row={row} viewerId={viewerId} />
							)}
						</li>
					))}
				</ul>
			</QueryState>
			<InfiniteEnd
				count={items.length}
				noun="reports"
				query={query}
				skeletonClassName="h-16 rounded-xl"
			/>
		</div>
	);
}
