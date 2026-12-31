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
import { EmptyState, Panel } from "@/components/admin/kit/surface";
import {
	useNothingHidden,
	useUrlFilters,
} from "@/components/admin/kit/use-url-filters";
import { InfiniteEnd } from "@/components/site/infinite-list";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";

import { MissionHead, MissionMaker } from "./mission-head";
import { PendingMission } from "./pending-mission";
import { useSubmissionList } from "./submission-queries";
import {
	EMPTY_TEXT,
	readStatus,
	STATUS_CHIPS,
	submissionHref,
} from "./submission-text";

/** Address-bar filter (`?status`); the default stays out of it. */
const DEFAULTS = { status: "pending" };

/** The next cards' height while they load: one that waits is a whole mission. */
const cardHeight = (status: MissionSubmissionResult) =>
	status === "pending" ? "h-96 rounded-xl" : "h-28 rounded-xl";

/**
 * One mission. A pending one is read and answered right here; for the others
 * it is a row, stacked on a phone, one line from `md` up.
 */
export function SubmissionRow({ row }: { row: MissionSubmissionRow }) {
	if (row.result === "pending") {
		return <PendingMission row={row} />;
	}
	return (
		<Panel className="grid gap-4 md:grid-cols-[minmax(0,1fr)_14rem_auto] md:items-center">
			<MissionHead row={row} />
			<MissionMaker row={row} />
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
			skeleton={
				// The same for every status: the one the browser remembers is only
				// known after the first paint (#5643).
				<SkeletonList className="h-28 rounded-xl" count={4} />
			}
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
	const [filters, setFilters, memory] = useUrlFilters(DEFAULTS);
	const status = readStatus(filters.status);
	const { items, pending, query } = useSubmissionList(status);
	useNothingHidden(
		memory,
		(pending ?? 0) > 0 && !query.isPlaceholderData && items.length === 0
	);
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
				error={firstLoadError(query)}
				items={items}
				loading={query.isPending}
				onRetry={query.refetch}
				status={status}
			/>
			<InfiniteEnd
				count={items.length}
				noun="missions"
				query={query}
				skeletonClassName={cardHeight(status)}
			/>
		</div>
	);
}
