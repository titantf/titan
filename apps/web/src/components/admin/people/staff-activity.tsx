"use client";

import {
	STAFF_ACTIVITY_DAYS,
	type StaffActivityDays,
} from "@hype/contracts/staff-activity";
import { Button } from "@hype/ui/components/button";
import { ArrowLeftIcon, ShieldIcon } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";

import {
	FilterBar,
	FilterChips,
	SortSelect,
} from "@/components/admin/kit/controls";
import { LoadError } from "@/components/admin/kit/load-error";
import { EmptyState, StaffPage } from "@/components/admin/kit/surface";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { useStaffActivity } from "@/components/admin-xp/queries";

import { RowsSkeleton } from "./list-states";
import {
	ACTIVITY_SORT_OPTIONS,
	activitySortOf,
	sortActivity,
	toggleSort,
} from "./staff-activity-sort";
import { StaffActivityTable } from "./staff-activity-table";

const DEFAULTS = { days: String(STAFF_ACTIVITY_DAYS[0]), sort: "most" };

const PERIODS = STAFF_ACTIVITY_DAYS.map((days) => ({
	label: `Last ${days} days`,
	value: String(days),
}));

/** The period in the address, the shortest when it is not one. */
const daysOf = (value: string): StaffActivityDays =>
	STAFF_ACTIVITY_DAYS.find((days) => String(days) === value) ??
	STAFF_ACTIVITY_DAYS[0];

/**
 * The owner's activity overview (#242): everyone on the team side by side,
 * with one switch for the period. The period and the order live in the
 * address bar, like on the other staff lists.
 */
export function StaffActivityOverview() {
	const [filters, setFilters] = useUrlFilters(DEFAULTS);
	const days = daysOf(filters.days);
	const sort = activitySortOf(filters.sort);
	const { data, error, isPending, isPlaceholderData, refetch } =
		useStaffActivity(days);
	const members = useMemo(
		() => sortActivity(data?.items ?? [], sort),
		[data, sort]
	);
	return (
		<StaffPage
			actions={
				<Button
					className="pointer-coarse:h-11 max-sm:h-11"
					nativeButton={false}
					render={<Link href="/admin/staff" />}
					variant="outline"
				>
					<ArrowLeftIcon />
					Team
				</Button>
			}
			description="What each staff member did lately, and what is still open. Only owners see this page."
			title="Staff activity"
		>
			<FilterBar className="pointer-coarse:[&_button]:h-11! max-sm:[&_button]:h-11!">
				<FilterChips
					label="Period"
					onChange={(next) => setFilters({ days: next })}
					options={PERIODS}
					value={String(days)}
				/>
				<SortSelect
					onChange={(next) => setFilters({ sort: next })}
					options={ACTIVITY_SORT_OPTIONS}
					value={sort}
				/>
			</FilterBar>
			{isPending ? <RowsSkeleton rows={8} /> : null}
			{error && !data ? (
				<LoadError
					error={error}
					onRetry={() => refetch()}
					title="Could not load the staff activity"
				/>
			) : null}
			{data && members.length === 0 ? (
				<EmptyState
					hint="Nobody has a staff role."
					icon={ShieldIcon}
					title="No team yet"
				/>
			) : null}
			{members.length > 0 ? (
				<StaffActivityTable
					loading={isPlaceholderData}
					members={members}
					onSort={(by) => setFilters({ sort: toggleSort(sort, by) })}
					sort={sort}
				/>
			) : null}
		</StaffPage>
	);
}
