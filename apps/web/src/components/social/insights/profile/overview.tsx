"use client";

// The overview of the Insights page (#924): one sentence, the four numbers
// with their chart, viewers, and followers, for the picked range.
import { insightSummary } from "@hype/contracts/profile-insight-rules";
import {
	PROFILE_INSIGHT_RANGES,
	type ProfileInsightRange,
} from "@hype/contracts/profile-insights";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { DownloadIcon } from "lucide-react";

import { FilterChips } from "@/components/admin/kit/controls";
import { EmptyState } from "@/components/admin/kit/surface";
import { ApiError } from "@/lib/api-client";
import { saveBlob } from "@/lib/file-downloads";

import { AudiencePanels } from "./audience";
import { FollowersPanel } from "./followers";
import { insightsCsv } from "./insight-days";
import { MetricCards, MetricChart } from "./metric-cards";
import { OverviewSkeleton } from "./overview-skeleton";
import {
	type InsightsState,
	replaceInsights,
	useProfileInsights,
} from "./queries";

const RANGE_LABEL: Record<ProfileInsightRange, string> = {
	"7d": "7 days",
	"30d": "30 days",
	"90d": "90 days",
	all: "All time",
};
const RANGES = PROFILE_INSIGHT_RANGES.map((value) => ({
	label: RANGE_LABEL[value],
	value,
}));

const failure = (error: unknown) =>
	error instanceof ApiError && error.status < 500
		? error.message
		: "Couldn't load the insights.";

export function InsightsOverview({ state }: { state: InsightsState }) {
	const query = useProfileInsights(state.range, state.player);
	const { data } = query;
	const save = () => {
		if (data) {
			saveBlob(
				new Blob([insightsCsv(data)], { type: "text/csv;charset=utf-8" }),
				`titan-insights-${data.from}-to-${data.to}.csv`
			);
		}
	};
	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<FilterChips
					label="Time range"
					onChange={(range) =>
						replaceInsights({ range: range === "30d" ? null : range })
					}
					options={RANGES}
					value={state.range}
				/>
				<Button
					disabled={!data || query.isPlaceholderData}
					onClick={save}
					variant="outline"
				>
					<DownloadIcon />
					Export
				</Button>
			</div>
			{data ? (
				<div
					className={cn("space-y-4", query.isPlaceholderData && "opacity-60")}
				>
					<p className="font-semibold text-lg">{insightSummary(data)}</p>
					<MetricCards data={data} picked={state.metric} />
					{data.range !== "all" && data.totals.views.previous === null ? (
						<p className="text-muted-foreground text-xs">
							The change against the range before shows once that whole range
							was counted.
						</p>
					) : null}
					<MetricChart data={data} picked={state.metric} />
					<AudiencePanels data={data} />
					<FollowersPanel data={data} />
				</div>
			) : null}
			{query.isPending ? <OverviewSkeleton /> : null}
			{query.isError && !data ? (
				<EmptyState title={failure(query.error)} />
			) : null}
		</div>
	);
}
