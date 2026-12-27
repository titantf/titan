"use client";

import {
	ADMIN_OVERVIEW_RANGE_DAYS,
	type AdminOverviewRange,
	type AdminOverviewSeries,
	type OverviewKpi,
} from "@hype/contracts/admin-overview";
import {
	type ChartConfig,
	ChartContainer,
	ChartTooltip,
} from "@hype/ui/components/chart";
import { cn } from "@hype/ui/lib/utils";
import { ArrowDownRightIcon, ArrowUpRightIcon } from "lucide-react";
import { useId } from "react";
import { Area, AreaChart } from "recharts";

import { Num } from "@/components/core/num";

import { DayTooltip, Fade } from "./chart-bits";
import { deltaOf, rangeText, svgId } from "./format";

interface Card {
	/** --chart-N of what the card counts (players 1, playtime 3, other 5). */
	color: string;
	/** Whether a rise is good news (else the pill stays neutral). */
	good: boolean;
	key: string;
	kpi: OverviewKpi;
	label: string;
	/** What the delta compares with. */
	since: string;
	spark: { day: string; v: number }[];
	sparkLabel: string;
}

function cardsOf(series: AdminOverviewSeries): Card[] {
	const n = ADMIN_OVERVIEW_RANGE_DAYS[series.range];
	const days = series.playersDaily;
	return [
		{
			color: "var(--chart-1)",
			good: true,
			key: "online",
			kpi: series.onlineNow,
			label: "Online now",
			since: `the same hour ${n} days ago`,
			spark: days.map((d) => ({ day: d.day, v: d.peakPlayers })),
			sparkLabel: "Peak players",
		},
		{
			color: "var(--chart-1)",
			good: true,
			key: "new",
			kpi: series.newPlayers,
			label: "New players",
			since: `the ${n} days before`,
			spark: days.map((d) => ({ day: d.day, v: d.newPlayers })),
			sparkLabel: "New players",
		},
		{
			color: "var(--chart-3)",
			good: true,
			key: "hours",
			kpi: series.hoursPlayed,
			label: "Hours played",
			since: `the ${n} days before`,
			spark: days.map((d) => ({ day: d.day, v: Math.round(d.hours) })),
			sparkLabel: "Hours played",
		},
		{
			color: "var(--chart-5)",
			good: false,
			key: "actions",
			kpi: series.staffActions,
			label: "Staff actions",
			since: `the ${n} days before`,
			spark: series.actionsDaily.map((d) => ({
				day: d.day,
				v: d.ban + d.mute + d.kick + d.appeal + d.ticket,
			})),
			sparkLabel: "Staff actions",
		},
	];
}

/** Online now, new players, hours played, staff actions: number, change, trend. */
export function KpiCards({ series }: { series: AdminOverviewSeries }) {
	return (
		<ul className="grid grid-cols-2 gap-4 lg:grid-cols-4">
			{cardsOf(series).map((card) => (
				<li key={card.key}>
					<KpiCard card={card} range={series.range} />
				</li>
			))}
		</ul>
	);
}

function KpiCard({ card, range }: { card: Card; range: AdminOverviewRange }) {
	return (
		<div className="flex h-full flex-col gap-2 rounded-xl bg-card p-3 md:p-4">
			<span className="truncate text-muted-foreground text-sm">
				{card.label}
			</span>
			<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
				<span className="font-display font-extrabold text-2xl tabular-nums leading-none md:text-3xl">
					<Num value={Math.round(card.kpi.value)} />
				</span>
				<DeltaPill card={card} />
			</div>
			<Spark card={card} range={range} />
		</div>
	);
}

function DeltaPill({ card }: { card: Card }) {
	const { percent, text } = deltaOf(card.kpi);
	if (percent === null) {
		return null;
	}
	const up = percent > 0;
	const down = percent < 0;
	let tone = "bg-tint text-muted-foreground";
	if (card.good && up) {
		tone = "bg-success/15 text-success";
	} else if (card.good && down) {
		tone = "bg-destructive/15 text-destructive";
	}
	let Icon: typeof ArrowUpRightIcon | null = null;
	if (up) {
		Icon = ArrowUpRightIcon;
	} else if (down) {
		Icon = ArrowDownRightIcon;
	}
	return (
		<span
			className={cn(
				"inline-flex h-5 items-center gap-0.5 rounded-full px-1.5 font-medium text-xs tabular-nums",
				tone
			)}
			title={`Compared with ${card.since}`}
		>
			{Icon ? <Icon aria-hidden className="size-3" /> : null}
			{text}
			<span className="sr-only"> compared with {card.since}</span>
		</span>
	);
}

/** 40 px trend of the range, one point per day. */
function Spark({ card, range }: { card: Card; range: AdminOverviewRange }) {
	const id = svgId(useId());
	if (!card.spark.some((d) => d.v > 0)) {
		return <div aria-hidden className="h-10" />;
	}
	const config = {
		v: { color: card.color, label: card.sparkLabel },
	} satisfies ChartConfig;
	const total = card.spark.reduce((sum, d) => sum + d.v, 0);
	return (
		<figure
			aria-label={`${card.sparkLabel} per day over ${rangeText(range)}, ${total.toLocaleString("en")} in all.`}
		>
			<ChartContainer className="aspect-auto h-10 w-full" config={config}>
				{/* The number and the name say it all: no Tab stop for the line. */}
				<AreaChart
					accessibilityLayer={false}
					data={card.spark}
					margin={{ bottom: 2, left: 0, right: 0, top: 2 }}
				>
					<defs>
						<Fade color="var(--color-v)" id={`${id}-fill`} />
					</defs>
					<ChartTooltip content={<DayTooltip />} cursor={false} />
					<Area
						dataKey="v"
						dot={false}
						fill={`url(#${id}-fill)`}
						isAnimationActive={false}
						stroke="var(--color-v)"
						strokeWidth={1.5}
						type="monotone"
					/>
				</AreaChart>
			</ChartContainer>
		</figure>
	);
}
