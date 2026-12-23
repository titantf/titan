"use client";

import type { PlayerLevelsResponse } from "@hype/contracts/player-levels";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { BadgeTrigger } from "@/components/badges/badge-trigger";
import {
	CollectorOpenButton,
	useCollectorOpener,
} from "@/components/badges/collector-window-context";
import { LevelNum } from "@/components/core/num";
import { RebirthMark } from "@/components/rebirth/rebirth-mark";
import { api } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";

import { badgeLabel, LevelBadge, type LevelKind } from "./level-badge";
import { careerRank, careerRankName } from "./level-badge-model";
import { levelsFromResponse, type PlayerLevel } from "./player-levels-model";

export type { PlayerLevel } from "./player-levels-model";

/** What each level is of: "Item collector Lv 29", never "29 Items". */
const NAMES: Record<LevelKind, string> = {
	cards: "Card collector",
	career: "Career",
	items: "Item collector",
	pass: "Battle pass",
	season: "Season",
};

/** A chip's level: a whole number, at least 1. */
const chipLevel = (l: PlayerLevel): number =>
	Math.max(1, Math.floor(l.level) || 1);

/**
 * The rank beside a level (#808): the career rank's name ("Assassin VI") and
 * the place on the running season's board ("#37"). Null when there is none.
 */
export function chipRank(l: PlayerLevel): string | null {
	if (l.kind === "career") {
		return careerRankName(careerRank(chipLevel(l)));
	}
	if (l.kind === "season" && l.place && l.place >= 1) {
		return `#${formatNumberFull(l.place)}`;
	}
	return null;
}

/** "Season 12" once the season's number is known, else the kind's name. */
const chipName = (l: PlayerLevel): string =>
	l.kind === "season" && l.season ? `Season ${l.season}` : NAMES[l.kind];

/** The chip's hover text: the badge's words, then the season place. */
function chipTitle(l: PlayerLevel): string {
	const label = badgeLabel(l.kind, chipLevel(l), Boolean(l.complete));
	return l.kind === "season" && l.place && l.season
		? `${label}, #${formatNumberFull(l.place)} in Season ${l.season}`
		: label;
}

/** Levels change slowly: a popover that opens again reuses the last answer. */
const STALE_MS = 5 * 60_000;

/**
 * The levels read itself (GET /api/social/profiles/:steamId/levels), shared
 * by the chips and the collector window (#1212), which also uses the
 * collector counts the chips leave out.
 */
export function usePlayerLevelsRead(steamId: string | null) {
	return useQuery({
		enabled: Boolean(steamId),
		queryFn: () =>
			api.get<PlayerLevelsResponse>(
				`/api/social/profiles/${encodeURIComponent(steamId ?? "")}/levels`
			),
		queryKey: ["social", "profiles", steamId, "levels"],
		retry: false,
		staleTime: STALE_MS,
	});
}

/**
 * Every level a player has, from one read (GET
 * /api/social/profiles/:steamId/levels): career, the running season, the
 * running battle pass and the item and card collectors. The server leaves out
 * what the viewer may not see (a private profile or inventory). Until it
 * answers, or when the read fails, only the career level shows.
 */
export function usePlayerLevels({
	career,
	rebirths,
	steamId,
}: {
	career: number;
	rebirths?: number;
	steamId: string | null;
}): PlayerLevel[] {
	const levels = usePlayerLevelsRead(steamId);
	return levels.data
		? levelsFromResponse(levels.data)
		: [{ kind: "career", level: career, rebirths }];
}

/** The chip's parts: the badge, its name and rank, the R mark, the level. */
function ChipParts({
	l,
	rebirthTrigger,
}: {
	l: PlayerLevel;
	/** Wraps the R mark, so a press on it opens the rebirth badges. */
	rebirthTrigger?: (mark: ReactNode) => ReactNode;
}) {
	const rank = chipRank(l);
	const plain = <RebirthMark count={l.rebirths} />;
	const mark =
		rebirthTrigger && (l.rebirths ?? 0) > 0 ? rebirthTrigger(plain) : plain;
	return (
		<>
			<LevelBadge
				complete={l.complete}
				kind={l.kind}
				level={l.level}
				showNumber={false}
				size={16}
			/>
			<span className="whitespace-nowrap text-muted-foreground">
				{chipName(l)}
			</span>
			{rank ? (
				<span className="whitespace-nowrap font-medium text-foreground tabular-nums">
					{rank}
				</span>
			) : null}
			{mark}
			<span className="whitespace-nowrap text-foreground tabular-nums">
				<span className="text-muted-foreground">Lv </span>
				<span className="font-semibold">
					<LevelNum value={chipLevel(l)} />
				</span>
			</span>
			{l.lifetime ? (
				<span className="whitespace-nowrap text-muted-foreground tabular-nums">
					<LevelNum value={l.lifetime} /> lifetime
				</span>
			) : null}
		</>
	);
}

/**
 * A player's levels as small chips: the badge, what the level is of, then
 * "Lv" and the number. Hover shows the full name (rank included).
 * Fills, not rules: `onMuted` for chips that sit on a muted panel.
 * The career and season chips open the badge window (#773) on their badges,
 * the R mark on the rebirth badges; `steamId` and `name` say whose they are.
 * The battle pass chip opens it on its ticket (#1430).
 */
export function PlayerLevelChips({
	className,
	extra,
	levels,
	name,
	onMuted = false,
	steamId,
}: {
	className?: string;
	/** One more chip after the levels (the admin level on a profile, #1203). */
	extra?: ReactNode;
	levels: readonly PlayerLevel[];
	name?: string | null;
	onMuted?: boolean;
	steamId?: string | null;
}) {
	const career = levels.find((l) => l.kind === "career");
	const season = levels.find((l) => l.kind === "season");
	// On the player's own profile page the collector chips open the
	// collector window (#1212); anywhere else they stay plain chips.
	const openCollector = useCollectorOpener(steamId);
	const request = {
		career: career?.level,
		name,
		rebirths: career?.rebirths,
		season: season?.level,
		steamId,
	};
	return (
		<ul aria-label="Levels" className={cn("flex flex-wrap gap-1.5", className)}>
			{levels.map((l) => {
				// One line while it fits; in a narrow box (the account menu, a
				// hover card) the chip wraps between its parts, never inside one,
				// so a long career row ("Mercenary III", rebirth, Lv, lifetime)
				// takes a second line instead of running past the edge (#1111).
				const chip = cn(
					"inline-flex min-h-6 max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 rounded-xl py-1 pr-2.5 pl-1.5 text-xs leading-4",
					onMuted ? "bg-background/70 dark:bg-background/45" : "bg-muted"
				);
				if (l.kind === "career" || l.kind === "season") {
					return (
						<li className="inline-flex max-w-full" key={l.kind}>
							<BadgeTrigger
								className={chip}
								request={{ ...request, family: l.kind }}
								title={chipTitle(l)}
							>
								<ChipParts
									l={l}
									rebirthTrigger={(mark) => (
										<BadgeTrigger
											className="inline-flex"
											request={{ ...request, family: "rebirth" }}
										>
											{mark}
										</BadgeTrigger>
									)}
								/>
							</BadgeTrigger>
						</li>
					);
				}
				if (l.kind === "pass") {
					return (
						<li className="inline-flex max-w-full" key={l.kind}>
							<BadgeTrigger
								className={chip}
								request={{
									source: { kind: "pass", level: chipLevel(l) },
									who: name ?? "You",
								}}
								title={chipTitle(l)}
							>
								<ChipParts l={l} />
							</BadgeTrigger>
						</li>
					);
				}
				const collector =
					openCollector && (l.kind === "items" || l.kind === "cards")
						? l.kind
						: null;
				return (
					<li
						className={cn(chip, collector && "relative")}
						key={l.kind}
						title={chipTitle(l)}
					>
						<ChipParts l={l} />
						{collector && openCollector ? (
							<CollectorOpenButton kind={collector} open={openCollector} />
						) : null}
					</li>
				);
			})}
			{extra ? <li className="inline-flex max-w-full">{extra}</li> : null}
		</ul>
	);
}

/** The chips with their data: one call for the account menu and the profile. */
export function PlayerLevels({
	career,
	className,
	extra,
	name,
	onMuted,
	rebirths,
	steamId,
}: {
	career: number;
	className?: string;
	/** One more chip after the levels (the admin level on a profile, #1203). */
	extra?: ReactNode;
	/** The player's name, for the badge window ("Kettle is here"). */
	name?: string | null;
	onMuted?: boolean;
	rebirths?: number;
	steamId: string | null;
}) {
	const levels = usePlayerLevels({ career, rebirths, steamId });
	return (
		<PlayerLevelChips
			className={className}
			extra={extra}
			levels={levels}
			name={name}
			onMuted={onMuted}
			steamId={steamId}
		/>
	);
}
