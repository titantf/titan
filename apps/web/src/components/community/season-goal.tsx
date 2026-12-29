"use client";

import { cn } from "@hype/ui/lib/utils";
import { ClockIcon, ZapIcon } from "lucide-react";
import { type CSSProperties, useId } from "react";
import { Num } from "@/components/core/num";
import {
	seasonAt,
	seasonColor,
	seasonTitle,
	timeLeft,
} from "@/components/seasons/season-look";
import { GoalMeter } from "./goal-meter";
import {
	boostBannerText,
	laggingTrack,
	meterMax,
	seasonQualifyText,
	shortLeft,
	shownPercent,
	trackPercent,
} from "./logic";
import { useMilestoneToast } from "./milestone-toast";
import { TopContributors } from "./top-contributors";
import type { CommunityTrack, SeasonGoalData } from "./types";
import { useNow } from "./use-now";
import "@/seasons.css";
import "@/community.css";

function TrackGauge({
	track,
	max,
	lagging,
}: {
	track: CommunityTrack;
	max: number;
	lagging: boolean;
}) {
	const pct = trackPercent(track);
	return (
		<li className="cg-trackcard" data-lagging={lagging ? "" : undefined}>
			<div className="flex items-baseline justify-between gap-2">
				<p className="cg-track-label">{track.label}</p>
				<p className="cg-track-pct">{shownPercent(pct)}%</p>
			</div>
			<p className="mt-0.5 text-[13px] text-white/70 tabular-nums">
				<b className="text-white">
					<Num value={track.current} />
				</b>{" "}
				/ <Num value={track.goal} /> {track.unit}
			</p>
			<GoalMeter
				className="mt-2.5"
				label={`${track.label}: community progress`}
				max={max}
				milestones={[]}
				paint="season"
				percent={pct}
				size="sm"
			/>
			{lagging ? <p className="cg-lag">Needs help</p> : null}
		</li>
	);
}

/** Three pipes from the track gauges meeting in one, into the season meter. */
function Feed() {
	return (
		<svg
			aria-hidden="true"
			className="cg-feed"
			preserveAspectRatio="none"
			viewBox="0 0 600 40"
		>
			<path d="M100 0 V14 Q100 20 106 20 H494 Q500 20 500 14 V0 M300 0 V40" />
			<path
				className="cg-feed-flow"
				d="M100 0 V14 Q100 20 106 20 H294 Q300 20 300 26 V40 M500 0 V14 Q500 20 494 20 H306 Q300 20 300 26 V40 M300 0 V40"
			/>
		</svg>
	);
}

/**
 * The season's community goal, worn in the season's colour: three track
 * gauges feed one big season meter (the average of the three). The 60%
 * milestone is the server boost; while it runs a live banner says so. Then
 * your qualification and the top contributors. Styles: `.cg-season` in
 * community.css.
 */
export function SeasonGoal({
	goal,
	className,
}: {
	goal: SeasonGoalData;
	className?: string;
}) {
	const now = useNow();
	const titleId = useId();
	const left = timeLeft(goal.season.endsAt, now);
	const banner = boostBannerText(goal.boostActiveUntil, now);
	const boostLeft = shortLeft(goal.boostActiveUntil, now);
	const max = meterMax(goal.milestones);
	const lag = laggingTrack(goal.tracks);
	useMilestoneToast(goal.milestones, `Season ${goal.season.number} goal`);
	const { you } = goal;
	let youState = "out";
	if (you) {
		youState = you.qualifies ? "in" : "short";
	}
	return (
		<section
			aria-labelledby={titleId}
			className={cn("cg-season", className)}
			style={
				{
					"--season-at": `${seasonAt(goal.season)}%`,
					"--season-color": seasonColor(goal.season),
				} as CSSProperties
			}
		>
			<span aria-hidden="true" className="cg-season-glow season-paint" />

			<div aria-live="polite" role="status">
				{banner ? (
					<p className="cg-boost">
						<span className="cg-boost-bolt">
							<ZapIcon aria-hidden="true" className="size-4" />
						</span>
						<span className="min-w-0 flex-1">
							<b>{banner}</b>
							<span className="cg-boost-sub">
								Server boost from the 60% milestone. Just play.
							</span>
						</span>
						<span className="cg-boost-live">Live</span>
					</p>
				) : null}
			</div>

			<div className="relative z-10 px-5 pt-6 pb-6 sm:px-8 sm:pt-8">
				<header className="flex flex-wrap items-start justify-between gap-3">
					<div className="min-w-0 space-y-1.5">
						<p className="cg-kicker">
							<span className="cg-kicker-chip cg-kicker-season season-paint">
								Season {goal.season.number}
							</span>
							Community goal
						</p>
						<h2 className="cg-title" id={titleId}>
							{seasonTitle(goal.season)}
						</h2>
						<p className="font-medium text-white/70">
							Three goals, one meter. Every track counts.
						</p>
					</div>
					<p className="cg-pill" suppressHydrationWarning>
						<ClockIcon aria-hidden="true" className="size-4" />
						{left ? `Ends in ${left}` : "Season over"}
					</p>
				</header>

				<ul className="cg-tracks">
					{goal.tracks.map((t) => (
						<TrackGauge
							key={t.id}
							lagging={lag?.id === t.id}
							max={max}
							track={t}
						/>
					))}
				</ul>
				<Feed />

				<GoalMeter
					boostLive={boostLeft ? `Live now, ${boostLeft}` : null}
					caption={
						<p className="cg-total text-white/70">
							The average of the three tracks
						</p>
					}
					className="mt-1"
					label={`Season ${goal.season.number} community goal`}
					max={max}
					milestones={goal.milestones}
					paint="season"
					percent={goal.percent}
				/>

				<div className="mt-6 grid gap-4 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:items-start">
					<section className="cg-you" data-state={youState}>
						<div className="flex items-start justify-between gap-3">
							<div className="min-w-0">
								<h3 className="font-bold text-base">Your part</h3>
								{you ? (
									<p className="cg-you-amount">
										{Math.floor(you.hours * 10) / 10}
										<span className="cg-you-unit">
											{" "}
											{you.hours === 1 ? "hour" : "hours"} played
										</span>
									</p>
								) : null}
							</div>
							{you ? (
								<span
									className="cg-stamp"
									data-state={you.qualifies ? "in" : "short"}
								>
									{you.qualifies ? "Qualified" : "Not yet"}
								</span>
							) : null}
						</div>
						<p className="mt-2 font-medium text-sm">{seasonQualifyText(you)}</p>
					</section>
					<TopContributors
						note="Across all three tracks"
						title="Top contributors"
						top={goal.top}
						unit="points"
					/>
				</div>
			</div>
		</section>
	);
}
