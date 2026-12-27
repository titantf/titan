"use client";

import { fullNumber } from "@hype/contracts/number-format";
import type {
	StaffServerHoursDay,
	StaffTopServer,
} from "@hype/contracts/staff-profile";
import {
	type ChartConfig,
	ChartContainer,
	ChartTooltip,
} from "@hype/ui/components/chart";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { DayTooltip } from "@/components/admin/overview/chart-bits";
import { GRID, longDay, shortDay } from "@/components/admin/overview/format";

const CONFIG = {
	hours: { color: "var(--chart-3)", label: "Hours on servers" },
} satisfies ChartConfig;

/** "12.5 h" */
const hoursText = (hours: number) =>
	`${fullNumber(Math.round(hours * 10) / 10)} h`;

/** One sentence for screen readers: the total and the longest day. */
function daysSummary(days: StaffServerHoursDay[]) {
	const total = days.reduce((sum, d) => sum + d.hours, 0);
	let best: StaffServerHoursDay | null = null;
	for (const d of days) {
		if (d.hours > 0 && (!best || d.hours > best.hours)) {
			best = d;
		}
	}
	const longest = best
		? `, the most on ${longDay(best.day)} (${hoursText(best.hours)})`
		: "";
	return `Hours on game servers per day over the last ${days.length} days: ${hoursText(total)} in all${longest}.`;
}

/** "Time on servers": hours on our game servers per day, 30 days. */
export function ServerTimeChart({ days }: { days: StaffServerHoursDay[] }) {
	const empty = days.every((d) => d.hours <= 0);
	return (
		<Panel>
			<PanelTitle hint="Hours per day, last 30 days" title="Time on servers" />
			{empty ? (
				<p className="mt-3 text-muted-foreground text-sm">
					No time on our game servers in the last 30 days.
				</p>
			) : (
				<figure aria-label={daysSummary(days)} className="mt-4">
					<ChartContainer
						className="aspect-auto h-[180px] w-full md:h-60"
						config={CONFIG}
					>
						<BarChart
							aria-label="Time on servers. The left and right arrow keys show each day."
							data={days}
							margin={{ bottom: 0, left: 0, right: 0, top: 8 }}
						>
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
								tickLine={false}
								width={36}
							/>
							<ChartTooltip content={<DayTooltip />} cursor={false} />
							<Bar dataKey="hours" fill="var(--color-hours)" radius={3} />
						</BarChart>
					</ChartContainer>
				</figure>
			)}
		</Panel>
	);
}

/** "Top servers": the five servers they spent the most hours on, 30 days. */
export function TopServers({ servers }: { servers: StaffTopServer[] }) {
	const top = Math.max(1, ...servers.map((s) => s.hours));
	return (
		<Panel>
			<PanelTitle hint="Hours, last 30 days" title="Top servers" />
			{servers.length === 0 ? (
				<p className="mt-3 text-muted-foreground text-sm">
					No time on our game servers in the last 30 days.
				</p>
			) : (
				<ol className="mt-4 space-y-3">
					{servers.map((s) => {
						const width = Math.max(2, (s.hours / top) * 100);
						return (
							<li className="space-y-1" key={s.name}>
								<div className="flex items-baseline justify-between gap-3 text-sm">
									<span className="min-w-0 truncate">{s.name}</span>
									<span className="shrink-0 font-medium tabular-nums">
										{hoursText(s.hours)}
									</span>
								</div>
								<div
									aria-hidden
									className="h-2 overflow-hidden rounded-full bg-muted"
								>
									<div
										className="h-full rounded-full bg-chart-3"
										style={{ width: `${width}%` }}
									/>
								</div>
							</li>
						);
					})}
				</ol>
			)}
		</Panel>
	);
}
