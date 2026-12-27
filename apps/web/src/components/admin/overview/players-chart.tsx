"use client";

import type {
	AdminOverviewRange,
	OverviewPlayersDay,
} from "@hype/contracts/admin-overview";
import { compactNumber, fullNumber } from "@hype/contracts/number-format";
import {
	type ChartConfig,
	ChartContainer,
	ChartLegend,
	ChartLegendContent,
	ChartTooltip,
} from "@hype/ui/components/chart";
import { useId } from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";

import { DayTooltip, Fade } from "./chart-bits";
import { GRID, longDay, peakOf, rangeText, shortDay, svgId } from "./format";

const CONFIG = {
	hours: { color: "var(--chart-3)", label: "Hours played" },
	peakPlayers: { color: "var(--chart-1)", label: "Peak players" },
} satisfies ChartConfig;

/** One sentence for screen readers: the busiest day and the hours in all. */
function summaryOf(days: OverviewPlayersDay[], range: AdminOverviewRange) {
	const peak = peakOf(days, (d) => d.peakPlayers);
	const hours = Math.round(days.reduce((sum, d) => sum + d.hours, 0));
	const busiest = peak
		? `, busiest on ${longDay(peak.day)} with ${fullNumber(peak.value)} online at once`
		: "";
	return `Peak players and hours played per day over ${rangeText(range)}${busiest}; ${fullNumber(hours)} hours played in all.`;
}

/**
 * "Players and playtime": the most people online at once each day (left
 * axis) and the hours they played (right axis).
 */
export function PlayersChart({
	days,
	range,
}: {
	days: OverviewPlayersDay[];
	range: AdminOverviewRange;
}) {
	const id = svgId(useId());
	const rows = days.map((d) => ({ ...d, hours: Math.round(d.hours) }));
	const empty = !rows.some((d) => d.peakPlayers > 0 || d.hours > 0);
	return (
		<Panel>
			<PanelTitle
				hint="Most people online at once, and hours played, per day"
				title="Players and playtime"
			/>
			{empty ? (
				<p className="mt-3 text-muted-foreground text-sm">
					No player counts were recorded in this range.
				</p>
			) : (
				<figure aria-label={summaryOf(days, range)} className="mt-4">
					<ChartContainer
						className="aspect-auto h-[180px] w-full md:h-[280px]"
						config={CONFIG}
					>
						<AreaChart
							aria-label="Players and playtime. The left and right arrow keys show each day."
							data={rows}
							margin={{ bottom: 0, left: 0, right: 0, top: 8 }}
						>
							<defs>
								<Fade color="var(--color-peakPlayers)" id={`${id}-players`} />
								<Fade color="var(--color-hours)" id={`${id}-hours`} />
							</defs>
							<CartesianGrid {...GRID} yAxisId="players" />
							<XAxis
								axisLine={false}
								dataKey="day"
								minTickGap={24}
								tickFormatter={shortDay}
								tickLine={false}
								tickMargin={8}
							/>
							<YAxis
								axisLine={false}
								tickCount={3}
								tickFormatter={compactNumber}
								tickLine={false}
								width={36}
								yAxisId="players"
							/>
							<YAxis
								axisLine={false}
								orientation="right"
								tickCount={3}
								tickFormatter={compactNumber}
								tickLine={false}
								width={44}
								yAxisId="hours"
							/>
							<ChartTooltip content={<DayTooltip />} />
							<Area
								dataKey="peakPlayers"
								fill={`url(#${id}-players)`}
								stroke="var(--color-peakPlayers)"
								strokeWidth={2}
								type="monotone"
								yAxisId="players"
							/>
							<Area
								dataKey="hours"
								fill={`url(#${id}-hours)`}
								stroke="var(--color-hours)"
								strokeWidth={2}
								type="monotone"
								yAxisId="hours"
							/>
							<ChartLegend content={<ChartLegendContent />} />
						</AreaChart>
					</ChartContainer>
				</figure>
			)}
		</Panel>
	);
}
