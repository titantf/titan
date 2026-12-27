"use client";

import { ADMIN_XP_SOURCE_NAMES } from "@hype/contracts/admin-xp";
import { compactNumber, fullNumber } from "@hype/contracts/number-format";
import {
	STAFF_XP_SERIES,
	STAFF_XP_SERIES_LABELS,
	type StaffProfileView,
	type StaffXpSeries,
	type StaffXpWeek,
} from "@hype/contracts/staff-profile";
import {
	ChartContainer,
	ChartLegend,
	ChartLegendContent,
	ChartTooltip,
	ChartTooltipContent,
} from "@hype/ui/components/chart";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { GRID, shortDay } from "@/components/admin/overview/format";
import { Num } from "@/components/core/num";
import { chartVar, SOURCE_STYLE, WEEKLY_CONFIG } from "./source-style";

const weekTotal = (w: StaffXpWeek) =>
	STAFF_XP_SERIES.reduce((sum, s) => sum + w.xp[s], 0);

/** One sentence for screen readers: the total and the best week. */
function weeklySummary(weeks: StaffXpWeek[]) {
	const total = weeks.reduce((sum, w) => sum + weekTotal(w), 0);
	let best: StaffXpWeek | null = null;
	for (const w of weeks) {
		if (!best || weekTotal(w) > weekTotal(best)) {
			best = w;
		}
	}
	const bestText = best
		? `, the most in the week of ${shortDay(best.week)} (${fullNumber(weekTotal(best))} XP)`
		: "";
	return `Team XP per week over the last ${weeks.length} weeks by source: ${fullNumber(total)} XP in all${bestText}.`;
}

/**
 * "Team XP by week": 12 weeks (Monday to Sunday) stacked by where the
 * XP came from, take-backs below the line. Beside "XP by source" the plot
 * grows to the row's height, so the card has no empty strip.
 */
export function WeeklyXpChart({ weeks }: { weeks: StaffXpWeek[] }) {
	const used = (s: StaffXpSeries) => weeks.some((w) => w.xp[s] !== 0);
	const shown = STAFF_XP_SERIES.filter(used);
	const data = weeks.map((w) => ({ week: w.week, ...w.xp }));
	return (
		<Panel className="flex flex-col lg:col-span-2">
			<PanelTitle hint="Last 12 weeks" title="Team XP by week" />
			{shown.length === 0 ? (
				<p className="mt-3 text-muted-foreground text-sm">
					No Team XP in the last 12 weeks.
				</p>
			) : (
				<figure
					aria-label={weeklySummary(weeks)}
					className="relative mt-4 h-[180px] md:h-60 lg:h-auto lg:min-h-60 lg:flex-1"
				>
					<ChartContainer
						className="absolute inset-0 aspect-auto"
						config={WEEKLY_CONFIG}
					>
						<BarChart
							aria-label="Team XP. The left and right arrow keys show each week."
							data={data}
							margin={{ bottom: 0, left: 0, right: 0, top: 8 }}
							stackOffset="sign"
						>
							<CartesianGrid {...GRID} />
							<XAxis
								axisLine={false}
								dataKey="week"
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
							<ChartTooltip
								content={
									<ChartTooltipContent
										className="border-0"
										labelFormatter={(_, payload) =>
											`Week of ${shortDay(String(payload?.[0]?.payload?.week ?? ""))}`
										}
									/>
								}
								cursor={false}
							/>
							{shown.map((s) => (
								<Bar
									dataKey={s}
									fill={`var(--color-${s})`}
									key={s}
									name={STAFF_XP_SERIES_LABELS[s]}
									stackId="xp"
								/>
							))}
							<ChartLegend
								content={<ChartLegendContent className="flex-wrap gap-y-1" />}
							/>
						</BarChart>
					</ChartContainer>
				</figure>
			)}
		</Panel>
	);
}

/** "XP by source": every source's share of their Team XP, largest first. */
export function SourceBars({
	data,
	wide,
}: {
	data: StaffProfileView;
	wide: boolean;
}) {
	const rows = data.sources.filter((s) => s.xp > 0);
	rows.sort((a, b) => b.xp - a.xp);
	const total = rows.reduce((sum, s) => sum + s.xp, 0);
	return (
		<Panel className={wide ? "lg:col-span-3" : undefined}>
			<PanelTitle hint="All time, after take-backs" title="XP by source" />
			{rows.length === 0 ? (
				<p className="mt-3 text-muted-foreground text-sm">
					No Team XP from any source yet.
				</p>
			) : (
				<ul className="mt-4 space-y-3">
					{rows.map((s) => {
						const share = s.xp / total;
						const percent = Math.round(share * 100);
						return (
							<li className="space-y-1" key={s.source}>
								<div className="flex items-baseline justify-between gap-3 text-sm">
									<span className="min-w-0 truncate">
										{ADMIN_XP_SOURCE_NAMES[s.source] ?? s.source}
									</span>
									<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
										<span className="font-medium text-foreground">
											<Num suffix=" XP" value={s.xp} />
										</span>
										{` · ${percent < 1 ? "<1" : percent}%`}
									</span>
								</div>
								<div
									aria-hidden
									className="h-2 overflow-hidden rounded-full bg-muted"
								>
									<div
										className="h-full rounded-full"
										style={{
											backgroundColor: chartVar(SOURCE_STYLE[s.source].color),
											width: `${Math.max(2, share * 100)}%`,
										}}
									/>
								</div>
							</li>
						);
					})}
				</ul>
			)}
		</Panel>
	);
}
