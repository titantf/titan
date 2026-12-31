"use client";

import type { RangeSeries } from "@hype/contracts/stats";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { usePathname, useSearchParams } from "next/navigation";

import { listHref } from "@/lib/search-query";

import { BarChart } from "./charts";
import {
	defaultRange,
	hasPoints,
	RANGE_LABELS,
	rangeNames,
	seriesKeys,
} from "./series-data";

const SERIES_LABELS: Record<string, string> = {
	bots: "Bots",
	messages: "Messages",
	players: "Players",
	playtimeHours: "Playtime (h)",
	sessions: "Sessions",
};
const BUCKET_TITLES: Record<string, string> = {
	byDay: "by day",
	byHour: "by hour",
	byWeekday: "by day of the week",
};

export interface EmptyCopy {
	description: string;
	title: string;
}

/** A dashboard section whose source has recorded nothing yet. */
export function EmptyPanel({ title, description }: EmptyCopy) {
	return (
		<Empty className="border bg-tint">
			<EmptyHeader>
				<EmptyTitle>{title}</EmptyTitle>
				<EmptyDescription>{description}</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

/**
 * Bar charts per bucket with a range picker; `empty` when nothing is recorded.
 * The range is in the address (`?range=1w`), so Back and a refresh keep it.
 */
export function RangePanels({
	ranges,
	empty,
}: {
	ranges: RangeSeries;
	empty: EmptyCopy;
}) {
	const names = rangeNames(ranges);
	const pathname = usePathname();
	const asked = useSearchParams().get("range");
	const first = defaultRange(names);
	const range = names.find((name) => name === asked) ?? first;
	if (!hasPoints(ranges)) {
		return <EmptyPanel {...empty} />;
	}
	const panels = ranges[range] ?? {};
	return (
		<div className="space-y-4">
			<ToggleGroup
				aria-label="Range"
				className="flex-wrap"
				onValueChange={(v) => {
					const [next] = v;
					if (next) {
						window.history.pushState(
							null,
							"",
							listHref(pathname, { range: next === first ? "" : next })
						);
					}
				}}
				size="sm"
				value={[range]}
				variant="outline"
			>
				{names.map((n) => (
					<ToggleGroupItem key={n} value={n}>
						{RANGE_LABELS[n]}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
			<div className="grid gap-4 lg:grid-cols-2">
				{Object.entries(panels).map(([bucket, points]) => {
					const title = `${RANGE_LABELS[range]}, ${BUCKET_TITLES[bucket] ?? bucket}`;
					return (
						<div className="rounded-lg bg-tint p-3" key={bucket}>
							<div className="mb-2 font-medium text-xs">{title}</div>
							<BarChart
								data={points}
								series={seriesKeys(points).map((k, i) => ({
									decimals: k === "playtimeHours",
									key: k,
									label: SERIES_LABELS[k] ?? k,
									muted: i > 0,
								}))}
								title={title}
							/>
						</div>
					);
				})}
			</div>
		</div>
	);
}
