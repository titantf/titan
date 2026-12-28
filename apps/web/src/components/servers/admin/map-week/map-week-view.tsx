"use client";

import { useQuery } from "@tanstack/react-query";

import { LoadError, SkeletonRows } from "../staff-list-parts";
import { mapWeekQuery } from "./map-week-queries";
import { WeekListPanel } from "./week-list-panel";
import { WeekPicksPanel } from "./week-picks-panel";
import { WeekPoolsPanel } from "./week-pools-panel";

/** Staff: the map of a week, the list behind it, and the map pools. */
export function MapWeekView({ canEdit }: { canEdit: boolean }) {
	const { data, error, isPending, refetch } = useQuery(mapWeekQuery);
	if (isPending) {
		return <SkeletonRows className="h-40 rounded-xl" count={3} />;
	}
	if (!data) {
		return (
			<LoadError
				error={error}
				onRetry={() => refetch()}
				title="The map of the week did not load"
			/>
		);
	}
	return (
		<div className="space-y-5">
			<WeekPicksPanel canEdit={canEdit} data={data} />
			<WeekListPanel canEdit={canEdit} list={data.list} />
			<WeekPoolsPanel canEdit={canEdit} data={data} />
		</div>
	);
}
