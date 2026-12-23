"use client";

// The list of /admin/mission-submissions (titantf/titan#1490): one status at
// a time, kept in the address bar; pending missions oldest first.
import type {
	MissionSubmissionResult,
	MissionSubmissionRow,
} from "@hype/contracts/mission-submissions";
import { Button } from "@hype/ui/components/button";
import { SwordsIcon } from "lucide-react";
import Link from "next/link";

import { FilterBar, FilterChips } from "@/components/admin/kit/controls";
import { Person } from "@/components/admin/kit/person";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState, Panel } from "@/components/admin/kit/surface";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { REVIEW_STATUS } from "@/components/mvm/mission-review-text";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { QueryState, SkeletonList } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { countLabel } from "@/lib/format";

import { useSubmissionList } from "./submission-queries";
import {
	EMPTY_TEXT,
	readStatus,
	STATUS_CHIPS,
	submissionHref,
} from "./submission-text";

/** Address-bar filter (`?status`); the default stays out of it. */
const DEFAULTS = { status: "pending" };

/** One mission: stacked on a phone, one row from `md` up. */
export function SubmissionRow({ row }: { row: MissionSubmissionRow }) {
	const { label, tone } = REVIEW_STATUS[row.result];
	return (
		<Panel className="grid gap-4 md:grid-cols-[minmax(0,1fr)_14rem_auto] md:items-center">
			<div className="grid min-w-0 gap-1.5">
				<div className="flex flex-wrap items-center gap-2">
					<StatusPill tone={tone}>{label}</StatusPill>
					{row.needsRafmod ? (
						<StatusPill tone="accent">Needs rafmod</StatusPill>
					) : null}
					{row.version > 1 ? (
						<StatusPill>Version {row.version}</StatusPill>
					) : null}
					{row.tests.length > 0 ? <StatusPill>Tested</StatusPill> : null}
				</div>
				<p className="wrap-anywhere font-medium">{row.title}</p>
				<p className="wrap-anywhere text-muted-foreground text-sm">
					{row.map} · {countLabel(row.waves, "wave")} ·{" "}
					<RelativeTime
						date={row.decidedAt ?? row.submittedAt}
						prefix={row.decidedAt ? "Decided" : "Sent"}
						withTitle
					/>
				</p>
			</div>
			<Person
				avatar={row.maker.avatar}
				id={row.maker.id}
				name={row.maker.name}
				size="sm"
				steamId={row.maker.steamId}
			/>
			<Button
				className="w-full md:w-auto"
				nativeButton={false}
				render={
					<Link
						aria-label={`Open ${row.title}`}
						href={submissionHref(row.id)}
					/>
				}
				variant="outline"
			>
				Open
			</Button>
		</Panel>
	);
}

/** The rows, or what stands in for them. */
export function SubmissionRows({
	error,
	items,
	loading,
	onRetry,
	status,
}: {
	error: unknown;
	items: readonly MissionSubmissionRow[];
	loading: boolean;
	onRetry: () => void;
	status: MissionSubmissionResult;
}) {
	return (
		<QueryState
			empty={<EmptyState icon={SwordsIcon} {...EMPTY_TEXT[status]} />}
			error={error}
			errorTitle="Couldn't load the missions"
			isEmpty={items.length === 0}
			loading={loading}
			onRetry={onRetry}
			skeleton={<SkeletonList className="h-28 rounded-xl" count={4} />}
		>
			<ul className="grid gap-3">
				{items.map((row) => (
					<li key={row.id}>
						<SubmissionRow row={row} />
					</li>
				))}
			</ul>
		</QueryState>
	);
}

export function SubmissionList() {
	const [filters, setFilters] = useUrlFilters(DEFAULTS);
	const status = readStatus(filters.status);
	const { items, pending, query } = useSubmissionList(status);
	const chips = STATUS_CHIPS.map((chip) =>
		chip.value === "pending" ? { ...chip, count: pending } : chip
	);
	return (
		<div className="space-y-3">
			<FilterBar>
				<FilterChips
					label="Status"
					onChange={(next) => setFilters({ status: next })}
					options={chips}
					value={status}
				/>
			</FilterBar>
			<SubmissionRows
				error={query.error}
				items={items}
				loading={query.isPending}
				onRetry={query.refetch}
				status={status}
			/>
			<InfiniteEnd
				count={items.length}
				noun="missions"
				query={query}
				skeletonClassName="h-28 rounded-xl"
			/>
		</div>
	);
}
