"use client";

import { missionDifficulty } from "@hype/contracts/mission-difficulty";
import type { MissionRunItem } from "@hype/contracts/mission-runs";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import { MapPicture } from "@/components/servers/map-picture";
import { prettyMap } from "@/components/servers/rotation-model";
import { RelativeTime } from "@/components/site/relative-time";

import { useMySteamId } from "./leaderboard-tables";
import { missionRunHref, modeLabel, unrankedText } from "./mission-runs";
import { Earned, Stars, Team } from "./mission-team";
import { missionTime } from "./mission-times";
import { RunInvalid } from "./run-invalid";

function Mark({
	className,
	short,
	words,
}: {
	className: string;
	short: string;
	words: string;
}) {
	return (
		<span
			className={cn(
				"rounded-full px-1.5 py-0.5 font-bold text-[10px] tabular-nums leading-none",
				className
			)}
		>
			<span aria-hidden>{short}</span>
			<span className="sr-only">{words}</span>
		</span>
	);
}

/** Its place on the board, WR for the first, and PR on a player's own best. */
export function RunMarks({
	personalBest,
	rank,
}: Pick<MissionRunItem, "personalBest" | "rank">) {
	if (rank === undefined && !personalBest) {
		return null;
	}
	return (
		<span className="mt-1 flex justify-end gap-1">
			{rank === 1 ? (
				<Mark
					className="bg-brand text-brand-foreground"
					short="WR"
					words="World record"
				/>
			) : null}
			{rank !== undefined && rank > 1 ? (
				<Mark
					className="bg-foreground/10 text-foreground"
					short={`#${rank}`}
					words={`Rank ${rank}`}
				/>
			) : null}
			{personalBest ? (
				<Mark
					className="bg-brand/15 text-brand-text"
					short="PR"
					words="Personal record"
				/>
			) : null}
		</span>
	);
}

/** With very large text (under 19rem) the picture and the time get own lines. */
function Run({ me, run }: { me: string | null; run: MissionRunItem }) {
	const { mission, mode, players, seconds, server, stars, status } = run;
	const why = status === "invalid" ? null : unrankedText(run);
	const map = prettyMap(mission.map);
	const facts = [
		map === mission.name ? null : map,
		missionDifficulty(mission),
		mode === "normal" ? null : modeLabel(mode),
		server?.name,
	].filter(Boolean);
	return (
		<li
			className={cn(
				"relative flex gap-3 rounded-xl bg-card p-3 transition-colors hover:bg-tint-strong has-[h2_a:focus-visible]:ring-2 has-[h2_a:focus-visible]:ring-ring max-[19rem]:flex-col sm:gap-4",
				status === "invalid" && "text-muted-foreground"
			)}
		>
			<MapPicture
				className="aspect-[16/10] h-fit w-20 shrink-0 rounded-lg sm:w-32"
				map={mission.map}
			/>
			<div className="min-w-0 flex-1 space-y-1.5">
				<div className="flex items-start justify-between gap-3 max-[19rem]:flex-wrap">
					<h2 className="min-w-0 break-words font-display font-extrabold text-[15px] uppercase leading-tight sm:text-lg">
						<Link
							className="outline-none after:absolute after:inset-0 focus-visible:underline"
							href={missionRunHref(run.id)}
						>
							{mission.name}
						</Link>
					</h2>
					<span className="shrink-0 text-right text-sm">
						{seconds === null ? null : (
							<b className="block tabular-nums">
								{missionTime(seconds, run.exact)}
							</b>
						)}
						{stars === undefined ? null : <Stars stars={stars} />}
						<RunMarks personalBest={run.personalBest} rank={run.rank} />
					</span>
				</div>
				<p className="text-muted-foreground text-xs">
					{facts.join(", ")}
					{" · "}
					<RelativeTime date={run.completedAt} withTitle />
					{why ? ` · ${why}` : null}
				</p>
				{status === "invalid" ? <RunInvalid invalid={run.invalid} /> : null}
				<Earned rewards={run.rewards} />
				{/* Over the link of the whole row, so the names open their profiles. */}
				<div className="relative z-10 w-fit max-w-full text-[13px]">
					<Team me={me} players={players} waves={run.waves} />
				</div>
			</div>
		</li>
	);
}

/** Finished runs, each a link to its page. */
export function MissionRunItems({ runs }: { runs: MissionRunItem[] }) {
	const me = useMySteamId();
	return (
		<ul className="space-y-2">
			{runs.map((run) => (
				<Run key={run.id} me={me} run={run} />
			))}
		</ul>
	);
}
