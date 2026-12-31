"use client";

// The list of /admin/applications (#1363): applicant, position, date,
// eligibility and status, newest first, endless. Filters stay in the address
// bar; on a phone they open in a sheet from the bottom.
import {
	APPLICATION_STATUS_TEXT,
	type ApplicationRow,
} from "@hype/contracts/admin-applications";
import { Button } from "@hype/ui/components/button";
import { CheckCircle2Icon, ClipboardListIcon, XCircleIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";

import { useSearchText } from "@/components/admin/content/use-search-text";
import {
	FilterChips,
	FilterReset,
	SearchField,
} from "@/components/admin/kit/controls";
import { Person } from "@/components/admin/kit/person";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState } from "@/components/admin/kit/surface";
import { useNothingHidden } from "@/components/admin/kit/use-url-filters";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { FiltersButton } from "@/components/site/filters-button";
import { InfiniteEnd } from "@/components/site/infinite-list";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { formatViewerDate } from "@/lib/utc";

import {
	DATE_OPTIONS,
	ELIGIBILITY_OPTIONS,
	missingRole,
	positionText,
	ROLE_OPTIONS,
	STATUS_OPTIONS,
	STATUS_TONE,
} from "./application-text";
import {
	type ApplicationFilters,
	activeFilters,
	type SetApplicationFilters,
	useApplicationFilters,
	useApplicationList,
} from "./use-applications";

/* The phone's filter sheet is a chunk of its own, loaded on first open. */
const FilterSheet = dynamic(
	() => import("@/components/site/filter-sheet").then((m) => m.FilterSheet),
	{ ssr: false }
);

/** Role, status, date and eligibility: in place on a computer, in the sheet on a phone. */
function FilterControls({
	filters,
	setFilters,
}: {
	filters: ApplicationFilters;
	setFilters: SetApplicationFilters;
}) {
	return (
		<div className="flex min-w-0 flex-col gap-2">
			<FilterChips
				label="Role"
				onChange={(next) => setFilters({ role: next })}
				options={ROLE_OPTIONS}
				value={filters.role}
			/>
			<FilterChips
				label="Status"
				onChange={(next) => setFilters({ status: next })}
				options={STATUS_OPTIONS}
				value={filters.status}
			/>
			<div className="flex min-w-0 flex-col gap-2 lg:flex-row lg:gap-4">
				<FilterChips
					label="Sent"
					onChange={(next) => setFilters({ date: next })}
					options={DATE_OPTIONS}
					value={filters.date}
				/>
				<FilterChips
					label="Eligibility"
					onChange={(next) => setFilters({ eligibility: next })}
					options={ELIGIBILITY_OPTIONS}
					value={filters.eligibility}
				/>
			</div>
		</div>
	);
}

function PhoneFilters({
	filters,
	setFilters,
}: {
	filters: ApplicationFilters;
	setFilters: SetApplicationFilters;
}) {
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	const active = activeFilters(filters);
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
					onClear={() =>
						setFilters({ date: "", eligibility: "", role: "", status: "" })
					}
					onOpenChange={setOpen}
					open={open}
					showLabel="Show applications"
				>
					<div className="pb-2">
						<FilterControls filters={filters} setFilters={setFilters} />
					</div>
				</FilterSheet>
			) : null}
		</>
	);
}

const COLUMNS =
	"sm:grid sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_6.5rem] sm:items-center sm:gap-4";

function Eligible({ row }: { row: ApplicationRow }) {
	const failed = row.eligibility.checks.filter((c) => !c.met).length;
	return row.eligibility.eligible ? (
		<span className="inline-flex items-center gap-1.5 text-success">
			<CheckCircle2Icon aria-hidden className="size-4 shrink-0" />
			Eligible
		</span>
	) : (
		<span className="inline-flex items-center gap-1.5 text-destructive">
			<XCircleIcon aria-hidden className="size-4 shrink-0" />
			{failed === 1 ? "1 check fails" : `${failed} checks fail`}
		</span>
	);
}

/**
 * The applicant opens their profile card; the rest of the row opens the
 * application (no link inside a link).
 */
function Row({ row }: { row: ApplicationRow }) {
	return (
		<div
			className={`flex flex-col gap-2 rounded-xl px-3 py-3 transition-colors hover:bg-tint ${COLUMNS}`}
		>
			<Person
				avatar={row.applicant.avatar}
				id={row.applicant.id}
				name={row.applicant.name}
				steamId={row.applicant.steamId}
				sub={row.applicant.steamId}
			/>
			<Link
				aria-label={`${positionText(row.position)} application of ${row.applicant.name}`}
				className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-md text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring sm:col-span-4 sm:grid sm:grid-cols-subgrid"
				href={`/admin/applications/${row.id}` as Route}
			>
				<span className="min-w-0 truncate font-medium">
					{positionText(row.position)}
				</span>
				<span className="text-muted-foreground">
					{formatViewerDate(row.createdAt)}
				</span>
				<Eligible row={row} />
				<span className="flex flex-wrap gap-1">
					<StatusPill tone={STATUS_TONE[row.status]}>
						{APPLICATION_STATUS_TEXT[row.status]}
					</StatusPill>
					{missingRole(row) ? (
						<StatusPill tone="wait">No role yet</StatusPill>
					) : null}
				</span>
			</Link>
		</div>
	);
}

/** Staff applications, newest first, with the issue's five filters. */
export function ApplicationList() {
	const [filters, setFilters, memory] = useApplicationFilters();
	const [applicant, setApplicant] = useSearchText(filters.applicant, (next) =>
		setFilters({ applicant: next })
	);
	const { items, query } = useApplicationList(filters);
	useNothingHidden(
		memory,
		query.isSuccess && !query.isPlaceholderData && items.length === 0
	);
	const filtered = Boolean(filters.applicant) || activeFilters(filters) > 0;
	const showAll = () => {
		setApplicant("");
		setFilters({
			applicant: "",
			date: "",
			eligibility: "",
			role: "",
			status: "",
		});
	};
	return (
		<div className="min-w-0 space-y-3">
			<div className="flex flex-wrap items-center gap-2">
				<SearchField
					label="Search applicants"
					onChange={setApplicant}
					placeholder="Applicant name or SteamID"
					value={applicant}
				/>
				<PhoneFilters filters={filters} setFilters={setFilters} />
				{/* On a phone the sheet clears them. */}
				<div className="hidden sm:contents">
					<FilterReset />
				</div>
			</div>
			<div className="hidden sm:block">
				<FilterControls filters={filters} setFilters={setFilters} />
			</div>
			<QueryState
				empty={
					<EmptyState
						action={
							filtered ? (
								<Button onClick={showAll} variant="outline">
									Show all applications
								</Button>
							) : undefined
						}
						hint={
							filtered
								? "Try another name, role, status or date."
								: "Applications from /apply and the ones staff add show up here."
						}
						icon={ClipboardListIcon}
						title={filtered ? "No application matches" : "No applications yet"}
					/>
				}
				error={firstLoadError(query)}
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={<SkeletonList className="h-16" count={6} />}
			>
				<div
					aria-hidden
					className={`hidden px-3 text-muted-foreground text-xs ${COLUMNS}`}
				>
					<span>Applicant</span>
					<span>Role</span>
					<span>Sent</span>
					<span>Eligibility</span>
					<span>Status</span>
				</div>
				<ul className="grid grid-cols-1 gap-1">
					{items.map((row) => (
						<li key={row.id}>
							<Row row={row} />
						</li>
					))}
				</ul>
			</QueryState>
			<InfiniteEnd
				count={items.length}
				noun="applications"
				query={query}
				skeletonClassName="h-16 rounded-xl"
			/>
		</div>
	);
}
