"use client";

// Followers on the Insights page (#924): how many there are now, how that
// grew over the range, who came and who left, and their countries.
import { compactNumber, fullNumber } from "@hype/contracts/number-format";
import {
	PROFILE_VIEWS_SINCE,
	type ProfileInsights,
} from "@hype/contracts/profile-insights";
import {
	type ChartConfig,
	ChartContainer,
	ChartTooltip,
} from "@hype/ui/components/chart";
import { useId, useState } from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { FilterChips } from "@/components/admin/kit/controls";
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
	countedDays,
	type FollowerPoint,
	fillDays,
	followerLine,
	groupDays,
	stepOf,
} from "./insight-days";
import { STEP_NOTE } from "./metric-cards";
import { countryRows, ShareList } from "./share-list";

type View = Exclude<keyof FollowerPoint, "day">;

const VIEWS: { label: string; value: View }[] = [
	{ label: "Overall", value: "total" },
	{ label: "Follows", value: "follows" },
	{ label: "Unfollows", value: "unfollows" },
];
const CONFIG = {
	follows: { color: "var(--chart-4)", label: "Follows" },
	total: { color: "var(--chart-1)", label: "Followers" },
	unfollows: { color: "var(--chart-2)", label: "Unfollows" },
} satisfies ChartConfig;
const NONE: Record<View, string> = {
	follows: "No new followers in this range.",
	total: "No followers yet.",
	unfollows: "Nobody unfollowed in this range.",
};
// Players who left before this day are not known.
const SINCE_NOTE: Record<View, string> = {
	follows: `Before ${longDay(PROFILE_VIEWS_SINCE)}, only players who still follow are counted.`,
	total: `Before ${longDay(PROFILE_VIEWS_SINCE)}, only players who still follow are counted.`,
	unfollows: `Counted since ${longDay(PROFILE_VIEWS_SINCE)}.`,
};

function GrowthChart({ data, view }: { data: ProfileInsights; view: View }) {
	const id = svgId(useId());
	const since = view === "unfollows" ? PROFILE_VIEWS_SINCE : null;
	const counted = countedDays(fillDays(data), since);
	const step = stepOf(counted.length);
	const rows = followerLine(groupDays(counted, step), data.followers.total);
	const notes = [
		PROFILE_VIEWS_SINCE > data.from ? SINCE_NOTE[view] : null,
		STEP_NOTE[step],
	].filter(Boolean);
	const { color, label } = CONFIG[view];
	return (
		<>
			{rows.every((row) => row[view] === 0) ? (
				<p className="mt-4 text-muted-foreground text-sm">{NONE[view]}</p>
			) : (
				<figure
					aria-label={`${label} over time, ${fullNumber(rows.at(-1)?.[view] ?? 0)} at the end.`}
					className="mt-4"
				>
					<ChartContainer
						className="aspect-auto h-[180px] w-full md:h-[220px]"
						config={{ [view]: CONFIG[view] }}
					>
						<AreaChart
							aria-label={`${label}. The left and right arrow keys show each ${step}.`}
							data={rows}
							margin={{ bottom: 0, left: 0, right: 8, top: 8 }}
						>
							<defs>
								<Fade color={color} id={id} />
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
							<Area
								dataKey={view}
								dot={rows.length < 3}
								fill={`url(#${id})`}
								stroke={`var(--color-${view})`}
								strokeWidth={2}
								type="linear"
							/>
						</AreaChart>
					</ChartContainer>
				</figure>
			)}
			{notes.length > 0 ? (
				<p className="mt-3 text-muted-foreground text-xs">{notes.join(" ")}</p>
			) : null}
		</>
	);
}

export function FollowersPanel({ data }: { data: ProfileInsights }) {
	const [view, setView] = useState<View>("total");
	const { countries, countriesOf, total } = data.followers;
	return (
		<Panel>
			<PanelTitle
				actions={
					<span className="font-semibold text-xl tabular-nums">
						<Num value={total} />
					</span>
				}
				title="Followers"
			/>
			<FilterChips
				className="mt-3"
				label="Followers chart"
				onChange={setView}
				options={VIEWS}
				value={view}
			/>
			<GrowthChart data={data} view={view} />
			<h3 className="mt-6 mb-3 font-semibold text-sm">Followers' countries</h3>
			<ShareList
				empty="None of your followers has a country on their profile."
				rows={countryRows(countries)}
			/>
			{countriesOf > 0 ? (
				<p className="mt-3 text-muted-foreground text-xs">
					From the country on their profile
					{countriesOf < total
						? `, for your newest ${fullNumber(countriesOf)} followers`
						: null}
					.
				</p>
			) : null}
		</Panel>
	);
}
