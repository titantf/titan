"use client";

// What the players of an opened MvM run did (#1893): the whole run, then each
// wave. Only the numbers the run was saved with are shown.
import {
	MISSION_RUN_STATS,
	type MissionRunDetail,
	type MissionRunPlayer,
	type MissionRunStat,
	type MissionRunTry,
	type MissionStats,
	type MissionTryPlayer,
} from "@hype/contracts/mission-runs";
import { cn } from "@hype/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { countLabel, formatNumberFull } from "@/lib/format";

import { fmt } from "./format";
import { useMySteamId } from "./leaderboard-tables";
import { type PlayedWave, playedWaves } from "./mission-runs";
import { Earned, Stars, TeamMember, UNDER_NAME } from "./mission-team";
import {
	isNamed,
	joinedMidway,
	missionTime,
	wavesThere,
} from "./mission-times";

/** On a tablet: three in a row when four would leave one or two alone. */
const tabletColumns = (count: number) =>
	count % 4 === 1 || count === 6 ? "sm:grid-cols-3" : "sm:grid-cols-4";

/** Side by side on a wide page, so the numbers of a team line up. */
const COLUMNS: Record<number, string> = {
	1: "lg:grid-cols-1",
	2: "lg:grid-cols-2",
	3: "lg:grid-cols-3",
	4: "lg:grid-cols-4",
	5: "lg:grid-cols-5",
	6: "lg:grid-cols-6",
	7: "lg:grid-cols-7",
};

function Numbers({
	recorded,
	stats,
}: {
	recorded: MissionRunStat[];
	stats: MissionStats;
}) {
	return (
		<dl
			className={cn(
				"grid flex-1 grid-cols-3 gap-x-4 gap-y-2",
				tabletColumns(recorded.length),
				COLUMNS[recorded.length]
			)}
		>
			{recorded.map((stat) => {
				const value = stats[stat];
				if (value === undefined) {
					return <div aria-hidden className="max-lg:hidden" key={stat} />;
				}
				return (
					<div key={stat}>
						<dt className="text-muted-foreground text-xs">
							{MISSION_RUN_STATS[stat]}
						</dt>
						<dd
							className="font-semibold text-sm tabular-nums"
							title={formatNumberFull(value)}
						>
							{stat === "cash" ? "$" : ""}
							{fmt(value)}
						</dd>
					</div>
				);
			})}
		</dl>
	);
}

/** A player's line: who they are, then their numbers. */
function PlayerLine({
	me,
	member,
	note,
	recorded,
	rewards,
	stats,
}: {
	me: string | null;
	member: Pick<MissionRunPlayer, "afk" | "classes" | "player" | "steamId">;
	note?: ReactNode;
	recorded: MissionRunStat[];
	rewards?: string[];
	stats: MissionStats;
}) {
	return (
		<li
			className={cn(
				"flex flex-col gap-2 px-4 py-3 lg:flex-row lg:items-center lg:gap-6",
				me === member.steamId && "bg-brand/15"
			)}
		>
			<div className="min-w-0 text-sm lg:w-72 lg:shrink-0">
				<TeamMember me={me} member={member} note={note} />
				<div className={member.player ? UNDER_NAME : undefined}>
					<Earned rewards={rewards} />
				</div>
			</div>
			{Object.keys(stats).length > 0 ? (
				<Numbers recorded={recorded} stats={stats} />
			) : null}
		</li>
	);
}

const LIST = "divide-y divide-border/60 overflow-hidden rounded-lg bg-card";

/** "Left before the end, 3 of 7 waves". */
function playerNote(
	player: MissionRunPlayer,
	waves: number | undefined
): string | null {
	const { finished } = player;
	const there = wavesThere(player);
	if (finished) {
		return (
			joinedMidway(player, waves) ??
			(there === undefined ? null : countLabel(there, "wave"))
		);
	}
	const played =
		there === undefined || waves === undefined
			? ""
			: `, ${there} of ${waves} waves`;
	return `Left before the end${played}`;
}

/** Everybody who played in the run, with all their waves added up. */
export function RunPlayers({
	run: { players, stats, waves },
}: {
	run: Pick<MissionRunDetail, "players" | "stats" | "waves">;
}) {
	const me = useMySteamId();
	return (
		<ul className={LIST}>
			{players.map((player) => (
				<PlayerLine
					key={player.steamId}
					me={me}
					member={player}
					note={playerNote(player, waves)}
					recorded={stats}
					rewards={player.rewards}
					stats={player.stats}
				/>
			))}
		</ul>
	);
}

/** The players of one try. */
function Try({
	cards,
	me,
	one,
	recorded,
	title,
}: {
	cards: ReadonlyMap<string, MissionRunPlayer>;
	me: string | null;
	one: MissionRunTry;
	recorded: MissionRunStat[];
	/** Left out for a wave won at the first try. */
	title: string | null;
}) {
	const memberOf = ({ afk, classes, steamId }: MissionTryPlayer) => ({
		afk,
		classes,
		player: cards.get(steamId)?.player ?? null,
		steamId,
	});
	return (
		<div>
			{title ? (
				<h4 className="px-4 pt-3 font-semibold text-sm">
					{title}{" "}
					<span className="font-normal text-muted-foreground">
						after {missionTime(one.seconds, one.exact)}
					</span>
				</h4>
			) : null}
			<ul className="divide-y divide-border/60">
				{one.players.map((player) => (
					<PlayerLine
						key={player.steamId}
						me={me}
						member={memberOf(player)}
						recorded={recorded}
						stats={player.stats}
					/>
				))}
			</ul>
		</div>
	);
}

/** Everybody who was there in one of the tries, by name. */
function namesOf(
	tries: MissionRunTry[],
	cards: ReadonlyMap<string, MissionRunPlayer>
): string {
	const steamIds = new Set(
		tries.flatMap((one) => one.players.map((player) => player.steamId))
	);
	return [...steamIds]
		.map((steamId) => {
			const player = cards.get(steamId)?.player ?? null;
			return (
				player?.name ??
				(isNamed({ player, steamId }) ? steamId : "Unknown player")
			);
		})
		.join(", ");
}

/**
 * One wave. What it holds is drawn when it is first opened: all tries of a
 * long run with everybody in them are tens of thousands of elements.
 */
function Wave({
	cards,
	me,
	played: { lost, tries, wave, won },
	recorded,
}: {
	cards: ReadonlyMap<string, MissionRunPlayer>;
	me: string | null;
	played: PlayedWave;
	recorded: MissionRunStat[];
}) {
	const details = useRef<HTMLDetailsElement>(null);
	const [drawn, setDrawn] = useState(false);
	// One opened before the page was ready told nobody.
	useEffect(() => {
		if (details.current?.open) {
			setDrawn(true);
		}
	}, []);
	return (
		<li className="overflow-hidden rounded-lg bg-card">
			<details
				className="group"
				onToggle={(event) => {
					if (event.currentTarget.open) {
						setDrawn(true);
					}
				}}
				ref={details}
			>
				<summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 outline-none hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
					<span className="min-w-0 flex-1">
						<span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
							<b className="font-display font-extrabold text-base uppercase">
								Wave {wave}
							</b>
							{won ? (
								<b className="tabular-nums">
									{missionTime(won.seconds, won.exact)}
								</b>
							) : null}
							{won?.stars === undefined ? null : <Stars stars={won.stars} />}
							{lost > 0 ? (
								<span className="text-muted-foreground">
									{lost} lost {lost === 1 ? "try" : "tries"}
								</span>
							) : null}
						</span>
						<span className="block truncate text-muted-foreground text-xs">
							{namesOf(tries, cards)}
						</span>
					</span>
					<ChevronDownIcon
						aria-hidden
						className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none"
					/>
				</summary>
				{drawn ? (
					<div className="divide-y divide-border border-border/60 border-t">
						{tries.map((one, index) => (
							<Try
								cards={cards}
								key={one.playedAt}
								me={me}
								one={one}
								recorded={recorded}
								title={
									tries.length > 1
										? `Try ${index + 1}, ${one.won ? "won" : "lost"}`
										: null
								}
							/>
						))}
					</div>
				) : null}
			</details>
		</li>
	);
}

/** Every wave of the run; one opens to its tries and who did what. */
export function RunWaveList({
	run,
}: {
	run: Pick<MissionRunDetail, "players" | "stats" | "tries">;
}) {
	const me = useMySteamId();
	const cards = new Map(run.players.map((player) => [player.steamId, player]));
	return (
		<ol className="space-y-2">
			{playedWaves(run).map((played) => (
				<Wave
					cards={cards}
					key={played.wave}
					me={me}
					played={played}
					recorded={run.stats}
				/>
			))}
		</ol>
	);
}
