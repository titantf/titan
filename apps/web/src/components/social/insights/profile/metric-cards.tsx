"use client";

// The four numbers of the Insights overview (#924), each against the range
// before, and the picked one over time.
import { compactNumber, fullNumber } from "@hype/contracts/number-format";
import type {
	ProfileInsightDayRow,
	ProfileInsights,
} from "@hype/contracts/profile-insights";
import {
	type ChartConfig,
	ChartContainer,
	ChartLegend,
	ChartLegendContent,
	ChartTooltip,
} from "@hype/ui/components/chart";
import { cn } from "@hype/ui/lib/utils";
import { ArrowDownRightIcon, ArrowUpRightIcon } from "lucide-react";
import { useId } from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { DayTooltip, Fade } from "@/components/admin/overview/chart-bits";
import {
	GRID,
	longDay,
	shortDay,
	svgId,
} from "@/components/admin/overview/format";
import { Num } from "@/components/core/num";

import {
	changeOf,
	countedDays,
	fillDays,
	groupDays,
	type InsightChange,
	type InsightMetricKey,
	type InsightStep,
	METRIC_SINCE,
	stepOf,
} from "./insight-days";
import { replaceInsights } from "./queries";

interface Line {
	color: string;
	key: string;
	label: string;
	of: (row: ProfileInsightDayRow) => number;
	/** Left out of the chart while there is nothing of it. */
	optional?: boolean;
}

interface Metric {
	hint: string;
	key: InsightMetricKey;
	label: string;
	/** What the number is made of, stacked in the chart. */
	lines: Line[];
}

const METRICS: Metric[] = [
	{
		hint: "Your posts and your profile, once per person a day",
		key: "views",
		label: "Views",
		lines: [
			{
				color: "var(--chart-1)",
				key: "posts",
				label: "Posts",
				of: (row) => row.postViews,
			},
			{
				color: "var(--chart-3)",
				key: "profile",
				label: "Profile",
				of: (row) => row.profileViews,
			},
		],
	},
	{
		hint: "People who saw you, each once a day",
		key: "viewers",
		label: "Viewers",
		lines: [
			{
				color: "var(--chart-1)",
				key: "followers",
				label: "Followers",
				of: (row) => row.followerViewers,
			},
			{
				color: "var(--chart-3)",
				key: "others",
				label: "Not following",
				of: (row) => row.viewers - row.followerViewers,
			},
		],
	},
	{
		hint: "New followers, less those who left",
		key: "netFollowers",
		label: "Net followers",
		lines: [
			{
				color: "var(--chart-4)",
				key: "net",
				label: "Net followers",
				of: (row) => row.follows - row.unfollows,
			},
		],
	},
	{
		hint: "Likes, comments and shares by others",
		key: "interactions",
		label: "Interactions",
		lines: [
			{
				color: "var(--chart-2)",
				key: "likes",
				label: "Likes",
				of: (row) => row.likes,
			},
			{
				color: "var(--chart-1)",
				key: "comments",
				label: "Comments",
				of: (row) => row.comments,
			},
			{
				color: "var(--chart-3)",
				key: "shares",
				label: "Shares",
				of: (row) => row.shares,
			},
			{
				color: "var(--chart-4)",
				key: "reposts",
				label: "Reposts",
				of: (row) => row.reposts,
				optional: true,
			},
			{
				color: "var(--chart-5)",
				key: "quotes",
				label: "Quotes",
				of: (row) => row.quotes,
				optional: true,
			},
		],
	},
];

const TONE = {
	down: "bg-destructive/15 text-destructive",
	level: "bg-tint text-muted-foreground",
	up: "bg-success/15 text-success",
} as const;

function ChangePill({ change }: { change: InsightChange }) {
	const Icon = change.up ? ArrowUpRightIcon : ArrowDownRightIcon;
	const rose = change.up ? "up" : "down";
	return (
		<span
			className={cn(
				"inline-flex h-5 items-center gap-0.5 rounded-full px-1.5 font-medium text-xs tabular-nums",
				TONE[change.up === null ? "level" : rose]
			)}
			title="Compared with the range before"
		>
			{change.up === null ? null : <Icon aria-hidden className="size-3" />}
			{change.text}
			<span className="sr-only"> compared with the range before</span>
		</span>
	);
}

/** The cards: a click draws that number in the chart under them. */
export function MetricCards({
	data,
	picked,
}: {
	data: ProfileInsights;
	picked: InsightMetricKey;
}) {
	return (
		<ul className="grid @xl:grid-cols-4 grid-cols-2 gap-3">
			{METRICS.map(({ hint, key, label }) => {
				const total = data.totals[key];
				const change = changeOf(key, total);
				return (
					<li key={key}>
						<button
							aria-pressed={key === picked}
							className={cn(
								"flex h-full w-full flex-col gap-2 rounded-xl bg-card p-3 text-left outline-none ring-inset transition-shadow focus-visible:ring-2 focus-visible:ring-ring md:p-4",
								key === picked
									? "ring-2 ring-foreground"
									: "hover:ring-1 hover:ring-foreground/20"
							)}
							onClick={() =>
								replaceInsights({ metric: key === "views" ? null : key })
							}
							title={hint}
							type="button"
						>
							<span className="text-muted-foreground text-sm">{label}</span>
							<span className="flex flex-wrap items-center gap-x-2 gap-y-1">
								<span className="font-display font-extrabold text-2xl tabular-nums leading-none md:text-3xl">
									{key === "netFollowers" && total.value > 0 ? "+" : null}
									<Num value={total.value} />
								</span>
								{change ? <ChangePill change={change} /> : null}
							</span>
						</button>
					</li>
				);
			})}
		</ul>
	);
}

export const STEP_NOTE: Record<InsightStep, string | null> = {
	day: null,
	month: "Each point is a month.",
	week: "Each point is a week, from its first day.",
};

/** The picked number over the range, from the first day it was counted. */
export function MetricChart({
	data,
	picked,
}: {
	data: ProfileInsights;
	picked: InsightMetricKey;
}) {
	const id = svgId(useId());
	const metric = METRICS.find(({ key }) => key === picked) ?? METRICS[0];
	if (!metric) {
		return null;
	}
	const since = METRIC_SINCE[metric.key];
	const counted = countedDays(fillDays(data), since);
	const step = stepOf(counted.length);
	const days = groupDays(counted, step);
	const lines = metric.lines.filter(
		({ of, optional }) => !optional || days.some((row) => of(row) > 0)
	);
	const rows = days.map((row) => ({
		day: row.day,
		...Object.fromEntries(lines.map(({ key, of }) => [key, of(row)])),
	}));
	const empty = days.every((row) => lines.every(({ of }) => of(row) === 0));
	const config: ChartConfig = Object.fromEntries(
		lines.map(({ color, key, label }) => [key, { color, label }])
	);
	const notes = [
		since && since > data.from ? `Counted since ${longDay(since)}.` : null,
		STEP_NOTE[step],
	].filter(Boolean);
	return (
		<Panel>
			<PanelTitle hint={metric.hint} title={`${metric.label} over time`} />
			{empty ? (
				<p className="mt-4 text-muted-foreground text-sm">
					Nothing to draw in this range yet.
				</p>
			) : (
				<figure
					aria-label={`${metric.label} over time: ${fullNumber(data.totals[metric.key].value)} from ${longDay(data.from)} to ${longDay(data.to)}.`}
					className="mt-4"
				>
					<ChartContainer
						className="aspect-auto h-[180px] w-full md:h-[260px]"
						config={config}
					>
						<AreaChart
							aria-label={`${metric.label}. The left and right arrow keys show each ${step}.`}
							data={rows}
							margin={{ bottom: 0, left: 0, right: 8, top: 8 }}
						>
							<defs>
								{lines.map(({ color, key }) => (
									<Fade color={color} id={`${id}-${key}`} key={key} />
								))}
							</defs>
							<CartesianGrid {...GRID} />
							<XAxis
								axisLine={false}
								dataKey="day"
								minTickGap={24}
								tickFormatter={shortDay}
								tickLine={false}
								tickMargin={8}
							/>
							<YAxis
								allowDecimals={false}
								axisLine={false}
								tickCount={3}
								tickFormatter={compactNumber}
								tickLine={false}
								width={36}
							/>
							<ChartTooltip content={<DayTooltip />} />
							{lines.map(({ key }) => (
								<Area
									dataKey={key}
									dot={rows.length < 3}
									fill={`url(#${id}-${key})`}
									key={key}
									stackId="all"
									stroke={`var(--color-${key})`}
									strokeWidth={2}
									type="linear"
								/>
							))}
							{lines.length > 1 ? (
								<ChartLegend content={<ChartLegendContent />} />
							) : null}
						</AreaChart>
					</ChartContainer>
				</figure>
			)}
			{notes.length > 0 ? (
				<p className="mt-3 text-muted-foreground text-xs">{notes.join(" ")}</p>
			) : null}
		</Panel>
	);
}
