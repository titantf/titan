"use client";

import { useEffect } from "react";
import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { LevelNum } from "@/components/core/num";
import { toast } from "@/lib/toast";
import { LevelBadge } from "./level-badge";
import { tierFor } from "./season-look";

/**
 * The level-up toast's body: the new level hex is struck in with a burst of
 * confetti behind it. A new metal says so.
 */
export function LevelUpCard({
	level,
	season,
	from,
}: {
	level: number;
	season: number;
	/** The level before, to tell a new metal apart. */
	from?: number;
}) {
	const tier = tierFor(level);
	const newMetal = from !== undefined && tierFor(from).id !== tier.id;
	return (
		<div className="level-up flex w-[var(--width,356px)] items-center gap-4 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-lg">
			<span className="relative inline-flex">
				<ConfettiBurst count={18} spread={70} />
				<LevelBadge level={level} pop size="md" />
			</span>
			<div className="min-w-0">
				<p className="font-bold">
					Level <LevelNum value={level} />
				</p>
				<p className="text-muted-foreground text-sm">
					{newMetal ? `You're ${tier.name} now. ` : ""}Season {season}
				</p>
			</div>
		</div>
	);
}

/** Shows the level-up toast. */
export function showLevelUp(level: number, season: number, from?: number) {
	toast.custom(
		() => <LevelUpCard from={from} level={level} season={season} />,
		{
			duration: 5000,
		}
	);
}

const KEY = "titan-season-level";

/**
 * Watches the player's season level and shows the level-up toast when it
 * goes up since this browser last saw it (one toast per climb, the newest
 * level). The first sighting of a season only remembers it.
 */
export function useLevelUpToast(season: number | null, level: number | null) {
	useEffect(() => {
		if (season === null || level === null) {
			return;
		}
		let seen: { level: number; season: number } | null = null;
		try {
			seen = JSON.parse(localStorage.getItem(KEY) ?? "null");
		} catch {
			seen = null;
		}
		if (seen && seen.season === season && level > seen.level) {
			showLevelUp(level, season, seen.level);
		}
		try {
			localStorage.setItem(KEY, JSON.stringify({ level, season }));
		} catch {
			// Private mode: no toast memory, nothing else changes.
		}
	}, [season, level]);
}
