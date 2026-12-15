"use client";

import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon, ZapIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { seasonAt, seasonColor } from "@/components/seasons/season-look";

import { GoalMeter } from "./goal-meter";
import {
	meterMax,
	nextMilestoneText,
	percentOf,
	shortLeft,
	shownPercent,
} from "./logic";
import type {
	CommunityMilestone,
	SeasonGoalData,
	WeeklyGoalData,
} from "./types";
import { useNow } from "./use-now";

function Row({
	label,
	percent,
	milestones,
	paint,
	extra,
	style,
}: {
	label: string;
	percent: number;
	milestones: CommunityMilestone[];
	paint: "weekly" | "season";
	extra?: ReactNode;
	style?: CSSProperties;
}) {
	return (
		<li className="cg-widget-row" style={style}>
			<div className="flex items-baseline justify-between gap-2">
				<p className="font-semibold text-sm">{label}</p>
				<p className="cg-widget-pct">{shownPercent(percent)}%</p>
			</div>
			<GoalMeter
				className="mt-1.5"
				label={`${label}: community goal`}
				max={meterMax(milestones)}
				milestones={milestones}
				paint={paint}
				percent={percent}
				size="sm"
			/>
			<p className="mt-1.5 truncate text-muted-foreground text-xs">
				<span className="font-semibold text-foreground">Next:</span>{" "}
				{nextMilestoneText(milestones)}
			</p>
			{extra}
		</li>
	);
}

/**
 * The home page card: this week's and this season's community goals as two
 * slim meters with their next milestone, and a link to /challenges (the page
 * that shows the community goal in full; there is no /community page).
 * Either can be null (no goal running). Styles: `.cg-widget` in community.css.
 */
export function CommunityWidget({
	weekly,
	season,
	className,
}: {
	weekly: WeeklyGoalData | null;
	season: SeasonGoalData | null;
	className?: string;
}) {
	const now = useNow();
	const boost = season ? shortLeft(season.boostActiveUntil, now) : null;
	return (
		<section className={cn("cg-widget", className)}>
			<header className="flex items-center justify-between gap-2">
				<h2 className="font-bold text-base">Community goals</h2>
				<Link className="cg-widget-link" href={"/challenges" as Route}>
					See all
					<ArrowRightIcon aria-hidden="true" className="size-3.5" />
				</Link>
			</header>
			{weekly || season ? (
				<ul className="mt-3 space-y-3.5">
					{weekly ? (
						<Row
							label="This week"
							milestones={weekly.milestones}
							paint="weekly"
							percent={percentOf(weekly.current, weekly.goal)}
						/>
					) : null}
					{season ? (
						<Row
							extra={
								boost ? (
									<p className="cg-widget-boost">
										<ZapIcon aria-hidden="true" className="size-3.5" />
										Double XP for everyone, {boost}
									</p>
								) : null
							}
							label="This season"
							milestones={season.milestones}
							paint="season"
							percent={season.percent}
							style={
								{
									"--season-at": `${seasonAt(season.season)}%`,
									"--season-color": seasonColor(season.season),
								} as CSSProperties
							}
						/>
					) : null}
				</ul>
			) : (
				<p className="mt-2 text-muted-foreground text-sm">
					No community goal is running right now.
				</p>
			)}
		</section>
	);
}
