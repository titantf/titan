"use client";

// The list of /admin/bug-reports (#1363): every bug players reported, with
// severity, area, reporter and linked GitHub issue, newest first, endless.
// Filters stay in the address bar; on a phone they open in a sheet from the
// bottom.
import {
	BUG_AREA_LABELS,
	BUG_SEVERITY_LABELS,
	type BugReportPerson,
	type BugReportRow,
} from "@hype/contracts/bug-reports";
import { Button } from "@hype/ui/components/button";
import { OptionSelect } from "@hype/ui/components/option-select";
import { BugIcon, UserIcon, XIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";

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
import { PickerShell } from "@/components/admin/pickers/picker-shell";
import { PlayerSearch } from "@/components/admin/pickers/player-search";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { FiltersButton } from "@/components/site/filters-button";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { QueryState, SkeletonList } from "@/components/site/query-state";

import {
	AREA_OPTIONS,
	activeFilters,
	type BugFilters,
	bugReportHref,
	emptyBugReports,
	ISSUE_OPTIONS,
	SEVERITY_OPTIONS,
	SEVERITY_TONE,
	SORT_OPTIONS,
	STATUS_CHIPS,
	statusTone,
	statusWords,
} from "./bug-report-text";
import {
	type SetBugFilters,
	useBugFilters,
	useBugReportList,
} from "./use-bug-reports";

/* The phone's filter sheet is a chunk of its own, loaded on first open. */
const FilterSheet = dynamic(
	() => import("@/components/site/filter-sheet").then((m) => m.FilterSheet),
	{ ssr: false }
);

const CLEARED = { area: "", issue: "", reporter: "", severity: "", status: "" };

/** "Reported by": a player picked in the staff player search (player reports too). */
export function ReporterFilter({
	reporter,
	picked,
	setFilters,
}: {
	/** The user id in the address, if any. */
	reporter: string | undefined;
	/** That player, named by the API (null while it loads or if unknown). */
	picked: BugReportPerson | null;
	setFilters: (patch: { reporter: string }) => void;
}) {
	const [open, setOpen] = useState(false);
	if (reporter) {
		return (
			<span className="inline-flex h-9 max-w-full items-center gap-1 rounded-md bg-tint pr-1 pl-3 text-sm">
				<span className="truncate">
					Reported by {picked?.name ?? "one player"}
				</span>
				<Button
					aria-label="Any reporter"
					onClick={() => setFilters({ reporter: "" })}
					size="icon-sm"
					variant="ghost"
				>
					<XIcon />
				</Button>
			</span>
		);
	}
	return (
		<>
			<Button onClick={() => setOpen(true)} variant="outline">
				<UserIcon /> Reporter
			</Button>
			<PickerShell
				description="Show only what this player reported."
				onOpenChange={setOpen}
				open={open}
				title="Filter by reporter"
			>
				<PlayerSearch
					onPick={(user) => {
						setOpen(false);
						setFilters({ reporter: user.id });
					}}
				/>
			</PickerShell>
		</>
	);
}

/** Status, severity, area, issue, reporter and sort. */
function FilterControls({
	filters,
	setFilters,
	reporter,
}: {
	filters: BugFilters;
	setFilters: SetBugFilters;
	reporter: BugReportPerson | null;
}) {
	return (
		<div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
			<FilterChips
				label="Status"
				onChange={(next) => setFilters({ status: next })}
				options={STATUS_CHIPS}
				value={filters.status}
			/>
			<OptionSelect
				aria-label="Severity"
				className="sm:w-40"
				onValueChange={(next) => setFilters({ severity: next })}
				options={SEVERITY_OPTIONS}
				value={filters.severity ?? ""}
			/>
			<OptionSelect
				aria-label="Area"
				className="sm:w-40"
				onValueChange={(next) => setFilters({ area: next })}
				options={AREA_OPTIONS}
				value={filters.area ?? ""}
			/>
			<OptionSelect
				aria-label="GitHub issue"
				className="sm:w-44"
				onValueChange={(next) => setFilters({ issue: next })}
				options={ISSUE_OPTIONS}
				value={filters.issue ?? ""}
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

function PhoneFilters(props: {
	filters: BugFilters;
	setFilters: SetBugFilters;
	reporter: BugReportPerson | null;
}) {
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
					showLabel="Show bug reports"
				>
					<div className="pb-2">
						<FilterControls {...props} />
					</div>
				</FilterSheet>
			) : null}
		</>
	);
}

/* Six columns need a wide screen; below it the facts go under the bug. */
const COLUMNS =
	"xl:grid xl:grid-cols-[minmax(0,2.4fr)_minmax(0,1.3fr)_6.5rem_minmax(0,1fr)_5rem_7.5rem] xl:items-center xl:gap-4";

const quiet = "text-muted-foreground";

function Row({ row }: { row: BugReportRow }) {
	const when = row.lastReplyAt ?? row.createdAt;
	return (
		<Link
			className={`flex flex-col gap-2 rounded-xl px-3 py-3 outline-none transition-colors hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring sm:grid sm:grid-cols-[minmax(0,1fr)_14rem] sm:items-center sm:gap-x-4 ${COLUMNS}`}
			href={bugReportHref(row.number)}
		>
			<span className="grid min-w-0 gap-0.5">
				<span className="wrap-anywhere font-medium text-sm">
					<span className={`${quiet} tabular-nums`}>#{row.number}</span>{" "}
					{row.subject}
				</span>
				<span className={`text-xs ${quiet}`}>
					{row.category} ·{" "}
					<StaffTime className="inline-block align-top" date={when} />
				</span>
			</span>
			<Person
				avatar={row.reporter.avatar}
				name={row.reporter.name}
				size="sm"
				steamId={row.reporter.steamId}
			/>
			<span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:col-span-2 xl:contents">
				<span>
					{row.severity ? (
						<StatusPill tone={SEVERITY_TONE[row.severity]}>
							{BUG_SEVERITY_LABELS[row.severity]}
						</StatusPill>
					) : (
						<span className={quiet}>No severity</span>
					)}
				</span>
				<span className={row.area ? "truncate" : `truncate ${quiet}`}>
					{row.area ? BUG_AREA_LABELS[row.area] : "No area"}
				</span>
				<span className={row.issue ? "tabular-nums" : quiet}>
					{row.issue ? `#${row.issue.number}` : "No issue"}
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

/** Bug reports with the issue's five filters, newest first. */
export function BugReportList() {
	const [filters, setFilters, memory] = useBugFilters();
	const [search, setSearch] = useSearchText(filters.q ?? "", (next) =>
		setFilters({ q: next })
	);
	const { items, query, reporter } = useBugReportList(filters);
	useNothingHidden(
		memory,
		query.isSuccess && !query.isPlaceholderData && items.length === 0
	);
	const controls = { filters, reporter, setFilters };
	const { action, hint, title } = emptyBugReports(filters);
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center gap-2">
				<SearchField
					label="Search bug reports"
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
						icon={BugIcon}
						title={title}
					/>
				}
				error={query.error}
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={<SkeletonList className="h-16" count={6} />}
			>
				<div aria-hidden className={`hidden px-3 text-xs ${quiet} ${COLUMNS}`}>
					<span>Bug</span>
					<span>Reporter</span>
					<span>Severity</span>
					<span>Area</span>
					<span>Issue</span>
					<span>Status</span>
				</div>
				<ul className="grid grid-cols-1 gap-1">
					{items.map((row) => (
						<li key={row.number}>
							<Row row={row} />
						</li>
					))}
				</ul>
			</QueryState>
			<InfiniteEnd
				count={items.length}
				noun="bug reports"
				query={query}
				skeletonClassName="h-16 rounded-xl"
			/>
		</div>
	);
}
