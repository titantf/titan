"use client";

// Insights of a forum thread (#1213), the post insights card (#790) for the
// thread's author and staff: Views, Viewers, Reach, Replies, Reactions and
// Subscribers against the author's typical thread, and views or engagement
// over time. The API answers 403 to anyone else; the card is not shown then.
import type { ThreadInsights } from "@hype/contracts/forum-insights";
import type {
	InsightAudience,
	InsightRange,
} from "@hype/contracts/social-insights";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PickMenu } from "@/components/social/insights/pick-menu";
import {
	InsightFilters,
	type MetricItem,
	MetricList,
	PrivateNote,
} from "@/components/social/insights/post-insights-card";
import {
	type ChartLabels,
	ViewsChart,
} from "@/components/social/insights/views-chart";
import { api } from "@/lib/api-client";

type Metric = keyof ThreadInsights["metrics"];

const METRICS: MetricItem<Metric>[] = [
	{ hint: "Reads, once per reader a day", key: "views", label: "Views" },
	{
		hint: "Different readers, signed in or not",
		key: "viewers",
		label: "Viewers",
	},
	{
		hint: "Signed-in players who opened this thread at least once",
		key: "reach",
		label: "Reach",
	},
	{ hint: "Replies from other players", key: "replies", label: "Replies" },
	{
		hint: "Emote reactions from other players",
		key: "reactions",
		label: "Reactions",
	},
	{
		hint: "Players subscribed to new replies",
		key: "follows",
		label: "Subscribers",
	},
];

type Chart = "engagement" | "views";

const CHART_LABEL: Record<Chart, string> = {
	engagement: "Engagement",
	views: "Views",
};

const CHART_TITLE: Record<Chart, string> = {
	engagement: "Engagement over time",
	views: "Views over time",
};

export const threadInsightsKey = (
	threadId: string,
	audience: InsightAudience,
	range: InsightRange
) => ["forum", "insights", threadId, audience, range] as const;

function useThreadInsights(
	threadId: string,
	audience: InsightAudience,
	range: InsightRange
) {
	return useQuery({
		placeholderData: (previous) => previous,
		queryFn: () =>
			api.get<ThreadInsights>(`/api/forum/threads/${threadId}/insights`, {
				audience,
				range,
			}),
		queryKey: threadInsightsKey(threadId, audience, range),
		retry: false,
		staleTime: 60_000,
	});
}

/** The chart's words: "your" for the author, "the author's" for staff. */
function chartLabels(chart: Chart, own: boolean): ChartLabels {
	const typical = own ? "Your typical thread" : "Author's typical thread";
	return {
		noun: "thread",
		self: "This thread",
		typical,
		typicalHint: `${typical} shows once there are 3 earlier threads.`,
		unit: chart === "views" ? "views" : "replies, reactions and subscribes",
	};
}

export function ThreadInsightsCard({
	threadId,
	own,
	className,
}: {
	threadId: string;
	/** The viewer wrote the thread (else: staff). */
	own: boolean;
	className?: string;
}) {
	const [audience, setAudience] = useState<InsightAudience>("all");
	const [range, setRange] = useState<InsightRange>("since");
	const [chart, setChart] = useState<Chart>("views");
	const insights = useThreadInsights(threadId, audience, range);
	const { data } = insights;
	if (insights.isError && !data) {
		return null;
	}
	const labels = chartLabels(chart, own);
	return (
		<Card className={className} size="sm">
			<CardHeader>
				<CardTitle>Insights</CardTitle>
				<PrivateNote own={own} />
			</CardHeader>
			<CardContent className="space-y-3">
				{data ? (
					<MetricList
						items={METRICS}
						metrics={data.metrics}
						typicalLabel={labels.typical}
					/>
				) : (
					<Skeleton aria-label="Loading insights" className="h-44 w-full" />
				)}
				<div className="space-y-2 border-t pt-3">
					<p className="font-semibold text-sm">{CHART_TITLE[chart]}</p>
					<InsightFilters
						audience={audience}
						onAudience={setAudience}
						onRange={setRange}
						range={range}
					>
						<PickMenu
							labels={CHART_LABEL}
							onChange={setChart}
							title="Chart"
							value={chart}
						/>
					</InsightFilters>
					{data ? (
						<ViewsChart
							labels={labels}
							series={chart === "views" ? data.series : data.engagement}
						/>
					) : null}
				</div>
			</CardContent>
		</Card>
	);
}
