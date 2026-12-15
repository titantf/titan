"use client";

import type { PlayerLevelsResponse } from "@hype/contracts/player-levels";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { LevelNum } from "@/components/core/num";
import { api } from "@/lib/api-client";

import { badgeLabel, LevelBadge, type LevelKind } from "./level-badge";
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

/** Levels change slowly: a popover that opens again reuses the last answer. */
const STALE_MS = 5 * 60_000;

/**
 * Every level a player has, from one read (GET
 * /api/social/profiles/:steamId/levels): career, the running season, the
 * running battle pass and the item and card collectors. The server leaves out
 * what the viewer may not see (a private profile or inventory). Until it
 * answers, or when the read fails, only the career level shows.
 */
export function usePlayerLevels({
	career,
	steamId,
}: {
	career: number;
	steamId: string | null;
}): PlayerLevel[] {
	const levels = useQuery({
		enabled: Boolean(steamId),
		queryFn: () =>
			api.get<PlayerLevelsResponse>(
				`/api/social/profiles/${encodeURIComponent(steamId ?? "")}/levels`
			),
		queryKey: ["social", "profiles", steamId, "levels"],
		retry: false,
		staleTime: STALE_MS,
	});
	return levels.data
		? levelsFromResponse(levels.data)
		: [{ kind: "career", level: career }];
}

/**
 * A player's levels as small chips: the badge, what the level is of, then
 * "Lv" and the number. Hover shows the full name (rank included).
 * Fills, not rules: `onMuted` for chips that sit on a muted panel.
 */
export function PlayerLevelChips({
	className,
	levels,
	onMuted = false,
}: {
	className?: string;
	levels: readonly PlayerLevel[];
	onMuted?: boolean;
}) {
	return (
		<ul aria-label="Levels" className={cn("flex flex-wrap gap-1.5", className)}>
			{levels.map((l) => (
				<li
					className={cn(
						"inline-flex h-6 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full pr-2.5 pl-1.5 text-xs leading-none",
						onMuted ? "bg-background/70 dark:bg-background/45" : "bg-muted"
					)}
					key={l.kind}
					title={badgeLabel(l.kind, chipLevel(l), Boolean(l.complete))}
				>
					<LevelBadge
						complete={l.complete}
						kind={l.kind}
						level={l.level}
						showNumber={false}
						size={16}
					/>
					<span className="text-muted-foreground">{NAMES[l.kind]}</span>
					<span className="text-foreground tabular-nums">
						<span className="text-muted-foreground">Lv </span>
						<span className="font-semibold">
							<LevelNum value={chipLevel(l)} />
						</span>
					</span>
				</li>
			))}
		</ul>
	);
}

/** The chips with their data: one call for the account menu and the profile. */
export function PlayerLevels({
	career,
	className,
	onMuted,
	steamId,
}: {
	career: number;
	className?: string;
	onMuted?: boolean;
	steamId: string | null;
}) {
	const levels = usePlayerLevels({ career, steamId });
	return (
		<PlayerLevelChips className={className} levels={levels} onMuted={onMuted} />
	);
}
