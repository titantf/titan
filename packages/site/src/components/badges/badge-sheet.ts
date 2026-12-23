import type { ReactNode } from "react";

/*
 * What the badge window shows of any badge (#1430): the big picture, what the
 * badge is, how to earn it, how far its holder is, and the full list of its
 * levels with the current one marked. Every kind of badge, medal and level
 * chip is put into this one shape, so they all open the same way: career,
 * season and rebirth (badge-family-sheet.tsx), team, contributor and donor
 * levels and the battle pass (staff-sheets.tsx) and the medals of a profile
 * (apps/web profile-medal-sheet.tsx).
 */

/** One level (or medal) of the list. */
export interface BadgeSheetStep {
	/** The badge drawn `size` px large; `interactive`: a drag turns it. */
	art: (size: number, interactive: boolean) => ReactNode;
	/** One more line under how to earn it ("Season 3 and Season 5"). */
	detail?: string | null;
	earned: boolean;
	/** The heading it is listed under; none when the list has one group. */
	group?: string;
	/** How it is earned, in a sentence. */
	how: string;
	key: string;
	/** Under its name in the list: the range, or what it asks for. */
	lines: readonly string[];
	name: string;
	/** Under its name in the big view: "Levels 151 to 175". */
	range?: string | null;
}

export interface BadgeSheet {
	/** Index of the holder's level, -1 for none (or a set without levels). */
	current: number;
	/** One more section under the list (where the team XP came from). */
	extra?: ReactNode;
	/** "38 levels to Assassin VII." */
	next?: string | null;
	/** What this kind of badge is, under the title. */
	note: string;
	/** From the current level to the next, 0 to 100; null when not known. */
	percent: number | null;
	/** Key of the badge that was pressed; the current one without it. */
	selected?: string | null;
	/** Where the holder stands: "team level 9, 3,825 team XP". */
	standing?: string | null;
	steps: readonly BadgeSheetStep[];
	title: string;
	/** Under the next level in the list: "38 levels to go". */
	toGo?: string | null;
	/** Index of the viewer's own level, when the sheet is someone else's. */
	viewerAt?: number;
	/** Whose badge: "You", or the player's name; null for nobody's. */
	who: string | null;
}

/** The step the window opens on: the pressed one, the current, the first. */
export function openStep(sheet: BadgeSheet): string | null {
	const { current, selected, steps } = sheet;
	const pressed = steps.find((s) => s.key === selected);
	return (pressed ?? steps[current] ?? steps[0])?.key ?? null;
}

/** How far `value` is from `from` to `to`, 0 to 100. */
export function percentBetween(
	value: number,
	from: number,
	to: number
): number {
	if (to <= from) {
		return 100;
	}
	return Math.min(100, Math.max(0, ((value - from) / (to - from)) * 100));
}
