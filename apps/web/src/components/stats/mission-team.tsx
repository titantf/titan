// The players of a run on the MvM records pages, with TF2's own class icons.
import type { MissionTimePlayer } from "@hype/contracts/mission-times";
import { cn } from "@hype/ui/lib/utils";
import { GiftIcon, StarIcon } from "lucide-react";
import type { ReactNode } from "react";

import { ClassIcon } from "@/components/core/class-icon";
import { countLabel } from "@/lib/format";

import { afkText, isNamed, joinedMidway } from "./mission-times";
import { PlayerCell, SteamName, YouPill } from "./player-cell";

/** Icons that have room beside a name; more stand under it. */
const FEW = 3;

/** The classes somebody had; nothing when they were not saved. */
export function ClassIcons({
	classes = [],
	className,
}: {
	classes?: MissionTimePlayer["classes"];
	className?: string;
}) {
	if (classes.length === 0) {
		return null;
	}
	return (
		<span
			className={cn("flex shrink-0 flex-wrap items-center gap-0.5", className)}
		>
			{classes.map((name) => (
				<ClassIcon className="size-4" key={name} named tfClass={name} />
			))}
		</span>
	);
}

/** What stands under a name starts below the name, not below the picture. */
export const UNDER_NAME = "pl-8";

/** A line under a name. Table cells do not wrap, but its end must be read. */
const NOTE = "block whitespace-normal text-muted-foreground text-xs";

/** Picture and name, then "You" and, for a player with a page, `icons`. */
function MemberName({
	icons,
	mine,
	player,
	steamId,
}: Pick<MissionTimePlayer, "player" | "steamId"> & {
	icons: ReactNode;
	mine: boolean;
}) {
	const you = mine ? <YouPill /> : null;
	if (player) {
		return (
			<PlayerCell
				beside={
					<>
						{you}
						{icons}
					</>
				}
				player={player}
				showLevel={false}
			/>
		);
	}
	return (
		<>
			<span className="min-w-0 truncate text-muted-foreground">
				{isNamed({ player, steamId }) ? (
					<SteamName name={steamId} steamId={steamId} />
				) : (
					"Unknown player"
				)}
			</span>
			{you}
		</>
	);
}

/**
 * One player: picture and name, their classes, and under it time away and a
 * note. The classes go under the name too when they would take its room.
 */
export function TeamMember({
	me,
	member: { afk, classes, player, steamId },
	narrow = false,
	note,
}: {
	me: string | null;
	member: Pick<MissionTimePlayer, "afk" | "classes" | "player" | "steamId">;
	/** In a list, where a phone has no room for any icon beside the name. */
	narrow?: boolean;
	note?: ReactNode;
}) {
	const under = player ? UNDER_NAME : undefined;
	const many = (classes?.length ?? 0) > FEW;
	const phoneUnder = narrow && !many;
	return (
		<>
			<div
				className={cn(
					"flex min-w-0",
					many ? "flex-col gap-1" : "items-center gap-2",
					phoneUnder && "max-sm:flex-col max-sm:items-stretch max-sm:gap-1"
				)}
			>
				<div className="flex min-w-0 items-center gap-2">
					<MemberName
						icons={
							many ? null : (
								<ClassIcons
									classes={classes}
									className={cn(phoneUnder && "max-sm:hidden")}
								/>
							)
						}
						mine={me === steamId}
						player={player}
						steamId={steamId}
					/>
				</div>
				{/* Beside a known player's name they stand in the cell above. */}
				{many || phoneUnder || !player ? (
					<ClassIcons
						classes={classes}
						className={cn(
							many && under,
							phoneUnder && player && "pl-8 sm:hidden"
						)}
					/>
				) : null}
			</div>
			{afk ? (
				<span className={cn(NOTE, under)}>
					<span className="mr-1 inline-block rounded-full bg-foreground/10 px-1.5 py-0.5 font-bold text-[10px] text-foreground leading-none">
						AFK
					</span>
					{afkText(afk)}
				</span>
			) : null}
			{note ? <span className={cn(NOTE, under)}>{note}</span> : null}
		</>
	);
}

/**
 * The team at the finish: side by side, one below the other on a phone.
 * Someone who joined midway stays listed, with the waves they played. The
 * column must not wrap: a wrapping one is as wide as its longest name.
 */
export function Team({
	me,
	players,
	waves,
}: {
	me: string | null;
	players: MissionTimePlayer[];
	/** Waves of the run; left out for a single wave. */
	waves?: number;
}) {
	const named = players.filter(isNamed);
	const nameless = players.length - named.length;
	return (
		<ul className="flex flex-wrap gap-x-4 gap-y-2 max-sm:flex-col max-sm:flex-nowrap">
			{named.map((member) => (
				<li className="min-w-0 sm:max-w-72" key={member.steamId}>
					<TeamMember
						me={me}
						member={member}
						narrow
						note={joinedMidway(member, waves)}
					/>
				</li>
			))}
			{nameless > 0 ? (
				<li className="text-muted-foreground">
					{countLabel(nameless, "unknown player")}
				</li>
			) : null}
		</ul>
	);
}

/** What a run gave a player and for what, "New PR, 12.4 s faster: +500 XP". */
export function Earned({ rewards = [] }: { rewards?: string[] }) {
	if (rewards.length === 0) {
		return null;
	}
	return (
		<ul aria-label="Rewards" className="mt-1 space-y-0.5 text-xs">
			{rewards.map((line) => (
				<li className="flex gap-1.5" key={line}>
					<GiftIcon
						aria-hidden
						className="mt-0.5 size-3 shrink-0 text-brand-text"
					/>
					<span className="min-w-0 break-words">{line}</span>
				</li>
			))}
		</ul>
	);
}

export function Stars({ stars }: { stars: number }) {
	return (
		<span className="inline-flex items-center gap-1">
			{stars}
			<StarIcon aria-hidden className="size-3.5 fill-current text-brand-text" />
			<span className="sr-only">{stars === 1 ? "star" : "stars"}</span>
		</span>
	);
}
