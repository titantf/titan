"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useState } from "react";
import { Num } from "@/components/core/num";
import { PlayerRole } from "@/components/player/player-level";
import { CareerLevelChip } from "@/components/rebirth/career-level-chip";
import { PlayerLink } from "@/components/social/profile-hover";
import { Panel, PlayerFace } from "../parts";
import { CountedFigures } from "../rules-drawn/figures";
import type { HqMember } from "../types";
import { RANK_NAMES } from "../words";

const SHORT = 10;
const GRID =
	"grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-2 px-2 sm:grid-cols-[1.75rem_minmax(0,1fr)_5rem_4.5rem_4.5rem_5rem] sm:gap-x-3";
const SIDE =
	"text-right text-muted-foreground text-xs tabular-nums max-sm:hidden";

function Row({
	isViewer,
	member,
	place,
	topXp,
}: {
	isViewer: boolean;
	member: HqMember;
	place: number;
	/** XP of the guild's first member: the full bar. */
	topXp: number;
}) {
	const { player, stats } = member;
	const rank = member.rank === "member" ? null : RANK_NAMES[member.rank];
	const hours = stats.hours === null ? null : Math.round(stats.hours);
	return (
		<li className={cn(GRID, "rounded-lg py-1.5", isViewer && "bg-tint-strong")}>
			<span className="text-right font-semibold text-muted-foreground text-sm tabular-nums">
				{place}
			</span>
			<span className="flex min-w-0 items-center gap-2">
				<PlayerFace className="size-7" player={player} />
				<span className="min-w-0">
					<span className="flex min-w-0 items-baseline gap-2">
						<PlayerLink
							className="truncate font-medium text-sm hover:underline"
							steamId={player.steamId}
						>
							{player.name}
							{isViewer ? (
								<span className="text-muted-foreground"> (you)</span>
							) : null}
						</PlayerLink>
						<PlayerRole className="self-center" steamId={player.steamId} />
						{rank ? (
							<span className="shrink-0 text-muted-foreground text-xs">
								{rank}
							</span>
						) : null}
					</span>
					<span className="flex items-center gap-1 text-muted-foreground text-xs tabular-nums sm:hidden">
						<CareerLevelChip level={stats.level} rebirths={stats.rebirths} />
						{hours === null ? null : (
							<span>
								· <Num value={hours} /> h
							</span>
						)}
					</span>
				</span>
			</span>
			<span
				aria-hidden="true"
				className="h-2 overflow-hidden rounded-[3px] bg-tint-strong max-sm:hidden"
			>
				<span
					className="block h-full rounded-[3px] bg-(--guild)"
					style={{
						width: `${topXp > 0 ? (stats.xp / topXp) * 100 : 0}%`,
					}}
				/>
			</span>
			<span className={SIDE}>
				<CareerLevelChip level={stats.level} rebirths={stats.rebirths} />
			</span>
			<span className={SIDE}>
				{hours === null ? (
					"-"
				) : (
					<>
						<Num value={hours} /> h
					</>
				)}
			</span>
			<span className="text-right font-semibold text-sm tabular-nums">
				<Num value={stats.xp} />
				<span className="sr-only"> XP</span>
			</span>
		</li>
	);
}

/**
 * The guild's members by what they brought it: XP, with level and hours
 * played, and a bar measured against the first of them. The seats taken are
 * drawn in the corner. Used while the guild weekly system has sent no week
 * for the members.
 */
export function MemberRoster({
	className,
	members,
	seats,
	viewerId,
}: {
	className?: string;
	members: HqMember[];
	seats: number;
	viewerId: string | undefined;
}) {
	const [all, setAll] = useState(false);
	const ranked = members.toSorted((a, b) => b.stats.xp - a.stats.xp);
	const viewerPlace = ranked.findIndex((m) => m.player.userId === viewerId) + 1;
	const short = Math.max(SHORT, viewerPlace);
	const shown = all ? ranked : ranked.slice(0, short);
	const topXp = ranked[0]?.stats.xp ?? 0;
	return (
		<Panel
			aside={
				<CountedFigures
					counted={members.length}
					total={Math.max(seats, members.length)}
					word="seats"
				/>
			}
			className={className}
			id="members"
			title="Members"
		>
			<div
				aria-hidden="true"
				className={cn(
					GRID,
					"pb-1.5 text-[11px] text-muted-foreground uppercase tracking-wide"
				)}
			>
				<span className="text-right">#</span>
				<span>Player</span>
				<span className="max-sm:hidden" />
				<span className="text-right max-sm:hidden">Level</span>
				<span className="text-right max-sm:hidden">Hours</span>
				<span className="text-right">XP</span>
			</div>
			<ol className="space-y-0.5">
				{shown.map((member, index) => (
					<Row
						isViewer={member.player.userId === viewerId}
						key={member.player.userId}
						member={member}
						place={index + 1}
						topXp={topXp}
					/>
				))}
			</ol>
			{ranked.length > short ? (
				<Button
					className="mt-2 w-full text-muted-foreground"
					onClick={() => setAll(!all)}
					size="sm"
					variant="ghost"
				>
					{all ? "Show fewer" : `Show all ${ranked.length} members`}
				</Button>
			) : null}
		</Panel>
	);
}
