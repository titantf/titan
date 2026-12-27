"use client";

import { compactNumber, fullNumber } from "@hype/contracts/number-format";
import type {
	PlayerReturnDay,
	PlayerSegment,
} from "@hype/contracts/player-return";
import {
	type ChartConfig,
	ChartContainer,
	ChartLegend,
	ChartLegendContent,
	ChartTooltip,
} from "@hype/ui/components/chart";
import { useId } from "react";
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { Panel, PanelTitle } from "../kit/surface";
import { DayTooltip, Fade } from "../overview/chart-bits";
import { GRID, shortDay, svgId } from "../overview/format";
import { SEGMENT_LABELS } from "./totals";

const LINES = ["connected", "gotIn", "played10"] as const;

const CONFIG = {
	connected: { color: "var(--chart-1)", label: "Connected" },
	gotIn: { color: "var(--chart-3)", label: "Got in" },
	played10: { color: "var(--chart-4)", label: "Played 10 minutes" },
} satisfies ChartConfig;

/** Connected, got in and played 10 minutes per day, for one kind of player. */
export function ArrivalsChart({
	days,
	segment,
}: {
	days: readonly PlayerReturnDay[];
	segment: PlayerSegment;
}) {
	const id = svgId(useId());
	const rows = days.map(({ day, players }) => ({ day, ...players[segment] }));
	const parts = LINES.map((line) => {
		const total = rows.reduce((sum, row) => sum + row[line], 0);
		return `${fullNumber(total)} ${CONFIG[line].label.toLowerCase()}`;
	});
	return (
		<Panel>
			<PanelTitle
				hint="Each player counts once a day"
				title={`${SEGMENT_LABELS[segment]} per day`}
			/>
			<figure
				aria-label={`${SEGMENT_LABELS[segment]} per day: ${parts.join(", ")} in all.`}
				className="mt-4"
			>
				<ChartContainer
					className="aspect-auto h-[180px] w-full md:h-60"
					config={CONFIG}
				>
					<AreaChart
						aria-label={`${SEGMENT_LABELS[segment]}. The left and right arrow keys show each day.`}
						data={rows}
						margin={{ bottom: 0, left: 0, right: 0, top: 8 }}
					>
						<defs>
							{LINES.map((line) => (
								<Fade
									color={`var(--color-${line})`}
									id={`${id}-${line}`}
									key={line}
								/>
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
						{LINES.map((line) => (
							<Area
								dataKey={line}
								fill={`url(#${id}-${line})`}
								key={line}
								stroke={`var(--color-${line})`}
								strokeWidth={2}
								type="monotone"
							/>
						))}
						<ChartLegend content={<ChartLegendContent />} />
					</AreaChart>
				</ChartContainer>
			</figure>
		</Panel>
	);
}
