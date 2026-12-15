import type { ReactNode } from "react";

/** One of the three places on a leaderboard podium. */
export interface PodiumEntry {
	/** Steam or worn still (prefer a worn `url256` when present). */
	avatarUrl?: string | null;
	/**
	 * Optional small mark beside the value on the plaque (the season podium
	 * puts the player's level hex here). Read after the value, so give it an
	 * accessible name (LevelBadge has one) or mark it aria-hidden.
	 */
	badge?: ReactNode;
	/**
	 * Future: `<WornLook3D …/>` or a worn render `<img>`, shown standing on the
	 * plinth in a fixed size box (see podium-figure-slot.tsx).
	 */
	figure?: ReactNode;
	/** Countries board: ISO code, shows a flag instead of a person. */
	flagCode?: string | null;
	/** Profile link. */
	href?: string;
	name: string;
	rank: 1 | 2 | 3;
	/** A player: the name opens their profile hover card. */
	steamId?: string | null;
	team?: "red" | "blu" | null;
	/** For a class silhouette when there is no figure and no avatar. */
	tf2Class?: string | null;
	/** Formatted metric, e.g. "1,204 kills". */
	value: string;
}

export type PodiumRank = PodiumEntry["rank"];

const RANKS: readonly PodiumRank[] = [1, 2, 3];

/**
 * The podium of a board: its first three rows (the board comes best first),
 * mapped to entries. A board of one or two rows gives one or two entries;
 * an empty board gives none.
 */
export function toPodiumEntries<T>(
	rows: readonly T[],
	map: (row: T, rank: PodiumRank) => Omit<PodiumEntry, "rank">
): PodiumEntry[] {
	const entries: PodiumEntry[] = [];
	for (const rank of RANKS) {
		const row = rows[rank - 1];
		if (row === undefined) {
			break;
		}
		entries.push({ ...map(row, rank), rank });
	}
	return entries;
}

export type PodiumFigureMode = "live3d" | "still" | "avatar";

/**
 * What stands on a plinth. On a large screen with motion allowed all three
 * places are live 3D figures (WornLook3D allows three per page). Phones and
 * reduced motion get the pre-rendered worn still (`url256`). A player with
 * no worn look keeps the Steam avatar (or the class silhouette).
 */
export function podiumFigureMode({
	isPhone,
	reducedMotion,
	has3D,
}: {
	rank: PodiumRank;
	isPhone: boolean;
	reducedMotion: boolean;
	has3D: boolean;
}): PodiumFigureMode {
	if (!has3D) {
		return "avatar";
	}
	if (!(isPhone || reducedMotion)) {
		return "live3d";
	}
	return "still";
}

const ORDINALS: Record<PodiumRank, string> = { 1: "1st", 2: "2nd", 3: "3rd" };

export const podiumOrdinal = (rank: PodiumRank): string => ORDINALS[rank];

/** What a screen reader hears for a place: "1st place, Name, 1,204 kills". */
export const podiumLabel = (
	entry: Pick<PodiumEntry, "rank" | "name" | "value">
) => `${podiumOrdinal(entry.rank)} place, ${entry.name}, ${entry.value}`;

/** Metal of a place. */
export const PODIUM_METAL: Record<PodiumRank, "gold" | "silver" | "bronze"> = {
	1: "gold",
	2: "silver",
	3: "bronze",
};
