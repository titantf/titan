"use client";

// Insights of a post, for its author (#790) and staff (#1528): Views,
// Viewers, Profile visits and Follows against the author's typical post, its
// reposts and quotes (#789), and views over time.
import type {
	InsightAudience,
	InsightMetric,
	InsightRange,
	PostInsights,
} from "@hype/contracts/social-insights";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { ChevronRightIcon, LockIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { Num } from "@/components/core/num";
import { QueryError } from "@/components/site/query-state";
import {
	AUDIENCE_LABEL,
	RANGE_LABEL,
	usePostInsights,
} from "./insights-queries";
import { PickMenu } from "./pick-menu";
import {
	POST_CHART_LABELS,
	STAFF_POST_CHART_LABELS,
	ViewsChart,
} from "./views-chart";

const METRICS: MetricItem<
	keyof PostInsights["metrics"] | "quotes" | "reposts"
>[] = [
	{ key: "views", label: "Views" },
	{ key: "viewers", label: "Viewers" },
	{ key: "profileVisits", label: "Profile visits" },
	{ key: "follows", label: "Follows" },
	{ hint: "By others, in all", key: "reposts", label: "Reposts" },
	{ hint: "By others, in all", key: "quotes", label: "Quotes" },
];

/** A count on its own, with no typical post to hold it against. */
const plain = (value: number): InsightMetric => ({
	compare: null,
	typical: null,
	value,
});

const COMPARE_LABEL = {
	higher: "Higher",
	lower: "Lower",
	typical: "Typical",
} as const;

/** The words around a post's numbers: the author's own, or staff's. */
export const postLabels = (own: boolean) =>
	own ? POST_CHART_LABELS : STAFF_POST_CHART_LABELS;

/** The Insights page of the whole profile (#924), on this post or reply. */
export const allInsightsHref = (postId?: string) =>
	(postId ? `/insights?post=${postId}` : "/insights") as Route;

export const insightsHref = (postId: string) =>
	`/activity/${postId}/insights` as Route;

function Compare({
	metric,
	typicalLabel,
}: {
	metric: InsightMetric;
	typicalLabel: string;
}) {
	if (!metric.compare) {
		return null;
	}
	return (
		<span
			className={cn(
				"text-xs",
				metric.compare === "higher"
					? "font-semibold text-foreground"
					: "text-muted-foreground"
			)}
			title={`${typicalLabel}: ${Math.round(metric.typical ?? 0)} at the same age`}
		>
			{COMPARE_LABEL[metric.compare]}
		</span>
	);
}

/** One row of numbers: its name and, on hover, what it counts. */
export interface MetricItem<K extends string> {
	hint?: string;
	key: K;
	label: string;
}

/** Numbers against the typical one, as rows (a card) or tiles (a page). */
export function MetricList<K extends string>({
	items,
	metrics,
	tiles = false,
	typicalLabel = "Your typical post",
}: {
	items: MetricItem<K>[];
	metrics: Record<K, InsightMetric>;
	tiles?: boolean;
	typicalLabel?: string;
}) {
	return (
		<dl className={cn(tiles ? "grid grid-cols-2 gap-2 sm:grid-cols-3" : "")}>
			{items.map(({ hint, key, label }) => (
				<div
					className={cn(
						"flex items-baseline justify-between gap-2",
						tiles ? "flex-col rounded-xl bg-tint p-3" : "py-1.5"
					)}
					key={key}
				>
					<dt className="text-muted-foreground text-sm" title={hint}>
						{label}
					</dt>
					<dd className="flex items-baseline gap-2">
						<span
							className={cn(
								"font-semibold tabular-nums",
								tiles ? "text-2xl" : "text-sm"
							)}
						>
							<Num value={metrics[key].value} />
						</span>
						<Compare metric={metrics[key]} typicalLabel={typicalLabel} />
					</dd>
				</div>
			))}
		</dl>
	);
}

/** The post's numbers, as rows (the card) or tiles (the insights page). */
export function InsightNumbers({
	data,
	own,
	tiles = false,
}: {
	data: PostInsights;
	/** The viewer wrote the post (else: staff). */
	own: boolean;
	tiles?: boolean;
}) {
	return (
		<MetricList
			items={METRICS}
			metrics={{
				...data.metrics,
				quotes: plain(data.quotes),
				reposts: plain(data.reposts),
			}}
			tiles={tiles}
			typicalLabel={postLabels(own).typical}
		/>
	);
}

/** Who and which span the numbers cover (`children`: more pickers first). */
export function InsightFilters({
	audience,
	range,
	onAudience,
	onRange,
	children,
}: {
	audience: InsightAudience;
	range: InsightRange;
	onAudience: (next: InsightAudience) => void;
	onRange: (next: InsightRange) => void;
	children?: ReactNode;
}) {
	return (
		<div className="-ml-2 flex flex-wrap gap-1 max-md:gap-y-4">
			{children}
			<PickMenu
				labels={AUDIENCE_LABEL}
				onChange={onAudience}
				title="Audience"
				value={audience}
			/>
			<PickMenu
				labels={RANGE_LABEL}
				onChange={onRange}
				title="Time range"
				value={range}
			/>
		</div>
	);
}

/** Who sees these numbers, said to the author (`own`) or to staff. */
export function PrivateNote({
	children,
	own,
}: {
	/** Other words, such as whose numbers staff look at. */
	children?: ReactNode;
	own: boolean;
}) {
	return (
		// Not a <p>: a page header puts it in its own one (#1424).
		<span className="flex items-center gap-1.5 text-muted-foreground text-xs">
			<LockIcon aria-hidden className="size-3" />
			{children ??
				(own
					? "Only you and staff can see these numbers."
					: "Only the author and staff can see these numbers.")}
		</span>
	);
}

/** "1,654 views ›" under a post, to its insights (author and staff). */
export function ViewsLink({ postId }: { postId: string }) {
	const views = usePostInsights(postId).data?.metrics.views.value;
	if (views === undefined) {
		return null;
	}
	return (
		<Link
			className="flex items-center gap-0.5 font-semibold hover:underline"
			href={insightsHref(postId)}
		>
			<Num value={views} /> {views === 1 ? "view" : "views"}
			<ChevronRightIcon aria-hidden className="size-3.5" />
		</Link>
	);
}

export function PostInsightsCard({
	own,
	postId,
}: {
	/** The viewer wrote the post (else: staff). */
	own: boolean;
	postId: string;
}) {
	const [audience, setAudience] = useState<InsightAudience>("all");
	const [range, setRange] = useState<InsightRange>("since");
	const insights = usePostInsights(postId, audience, range);
	const { data } = insights;
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Insights</CardTitle>
				<PrivateNote own={own} />
			</CardHeader>
			<CardContent className="space-y-3">
				{data ? <InsightNumbers data={data} own={own} /> : null}
				{insights.isPending ? (
					<Skeleton aria-label="Loading insights" className="h-32 w-full" />
				) : null}
				{insights.isError && !data ? (
					<QueryError
						className="rounded-xl bg-tint p-4"
						error={insights.error}
						onRetry={() => insights.refetch()}
						title="Couldn't load the insights"
					/>
				) : null}
				<div className="space-y-2 border-t pt-3">
					<p className="font-semibold text-sm">Views over time</p>
					<InsightFilters
						audience={audience}
						onAudience={setAudience}
						onRange={setRange}
						range={range}
					/>
					{data ? (
						<ViewsChart labels={postLabels(own)} series={data.series} />
					) : null}
				</div>
				<Link
					className="flex items-center justify-between rounded-lg py-1 font-semibold text-sm hover:underline"
					href={insightsHref(postId)}
				>
					See all insights
					<ChevronRightIcon aria-hidden className="size-4" />
				</Link>
			</CardContent>
		</Card>
	);
}
