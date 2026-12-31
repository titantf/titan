"use client";

/*
 * What an arcade play paid (#989): the XP, the battle pass XP, the gems of the
 * "Play the Arcade" daily task and a level up, as a small pill at the bottom
 * of the screen for a moment. Each game calls
 * showPlayReward with the `play` its API answered; the arcade layout mounts
 * PlayRewardPop once. Plays of one game close together add up in one pill,
 * and the "daily limit reached" note shows once per game per page view so a
 * capped player is not told on every click. The pill never takes a click and
 * sits above dialogs (the chest reel) so it is seen there too.
 */
import type { ArcadePlayReward } from "@hype/contracts/arcade-play";
import { ARCADE_PLAY_RULES } from "@hype/contracts/arcade-play-rules";
import { SparklesIcon } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";

import { withCurrency } from "@/components/core/currency-amount";
import { countLabel, formatNumber } from "@/lib/format";

interface Pop {
	battlepassXp: number;
	capped: boolean;
	dailyGems: number;
	game: ArcadePlayReward["game"];
	id: number;
	/** The highest level reached, 0 for none. */
	level: number;
	xp: number;
	xpCap: number;
}

const SHOW_MS = 2800;
const listeners = new Set<() => void>();
const cappedShown = new Set<string>();
let current: Pop | null = null;
let nextId = 1;

function emit() {
	for (const listener of listeners) {
		listener();
	}
}

/** The reward of one play, in words (also used by notes that show it inline). */
export function playRewardText(
	play: Pick<
		ArcadePlayReward,
		"battlepassXp" | "capped" | "dailyGems" | "game" | "xp" | "xpCap"
	>
): string | null {
	const parts: string[] = [];
	if (play.xp > 0) {
		parts.push(`+${formatNumber(play.xp)} XP`);
	}
	if (play.battlepassXp > 0) {
		parts.push(`+${formatNumber(play.battlepassXp)} battle pass XP`);
	}
	if (play.dailyGems > 0) {
		parts.push(`+${countLabel(play.dailyGems, "gem")} for today's arcade task`);
	}
	if (parts.length > 0) {
		return `${parts.join(", ")}.`;
	}
	if (play.capped) {
		return `You reached today's ${formatNumber(play.xpCap)} XP limit for ${ARCADE_PLAY_RULES[play.game].label}.`;
	}
	return null;
}

/**
 * Shows what a play paid; a no-op for a play that paid nothing and on a page
 * without the pill (outside the arcade), so nothing stale shows up later.
 */
export function showPlayReward(play: ArcadePlayReward | null | undefined) {
	if (!play || listeners.size === 0) {
		return;
	}
	const paid = play.xp > 0 || play.dailyGems > 0;
	if (!paid) {
		if (!play.capped || cappedShown.has(play.game)) {
			return;
		}
		cappedShown.add(play.game);
	}
	const prev = current && current.game === play.game && paid ? current : null;
	nextId += 1;
	current = {
		battlepassXp: (prev ? prev.battlepassXp : 0) + play.battlepassXp,
		capped: play.capped,
		dailyGems: (prev ? prev.dailyGems : 0) + play.dailyGems,
		game: play.game,
		id: nextId,
		level: Math.max(prev ? prev.level : 0, ...play.levelUps, 0),
		xp: (prev ? prev.xp : 0) + play.xp,
		xpCap: play.xpCap,
	};
	emit();
}

/**
 * Tells `listener` about every change of the pill. When the last page with the
 * pill goes, the reward on it goes too: its timer stops with that page, so the
 * next one would show the same reward again.
 */
export function watchPlayReward(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
		if (listeners.size === 0) {
			current = null;
		}
	};
}

export const shownPlayReward = () => current;
const readServer = () => null;

/** The pill itself, mounted once by the arcade layout. */
export function PlayRewardPop() {
	const pop = useSyncExternalStore(
		watchPlayReward,
		shownPlayReward,
		readServer
	);
	useEffect(() => {
		if (!pop) {
			return;
		}
		const { id } = pop;
		const timer = window.setTimeout(() => {
			if (current?.id === id) {
				current = null;
				emit();
			}
		}, SHOW_MS);
		return () => window.clearTimeout(timer);
	}, [pop]);
	return (
		<div
			className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-[60] flex justify-center px-4"
			role="status"
		>
			{pop ? (
				<p
					className="motion-safe:fade-in motion-safe:slide-in-from-bottom-2 flex max-w-full items-center gap-2 rounded-full border bg-popover px-4 py-2 font-medium text-popover-foreground text-sm shadow-lg motion-safe:animate-in"
					key={pop.id}
				>
					<SparklesIcon aria-hidden className="size-4 shrink-0 text-primary" />
					<span>
						{withCurrency(playRewardText(pop))}
						{pop.level > 0 ? ` Level ${formatNumber(pop.level)}!` : ""}
					</span>
				</p>
			) : null}
		</div>
	);
}
