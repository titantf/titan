// The MvM Book (#4074): which missions a player finished, their stars, and the
// star chests and map chests they have.
// GET /api/social/profiles/:steamId/missions/book
import type { MissionTier } from "./staff-map-pools";

/** The star counts that pay a chest. */
export const BOOK_STARS = [2, 3, 4, 5] as const;
export type BookStar = (typeof BOOK_STARS)[number];

/** The most stars of a run. */
export const BOOK_MOST_STARS = 5;

/** Why a mission is not part of the book's 100%. */
export type BookExtraReason = "other" | "short" | "unused";

/** A difficulty with its own board. */
interface BookMode {
	extended: boolean;
	x1000: boolean;
}

/** The player's fastest ranked run of the mission. */
export interface BookBest extends BookMode {
	/** Known to the millisecond; absent: whole seconds. */
	exact?: true;
	seconds: number;
	teamSize?: number;
}

/** What the next star asks for. */
export interface BookNext {
	/** Where the player is closest to it; absent when nobody knows the time. */
	at?: BookMode & {
		/** Seconds to win on their best time there; 0 when it is fast enough now. */
		gap: number;
		/** The slowest seconds that still get it. */
		seconds: number;
		teamSize: number;
	};
	stars: number;
}

/** What a player has on a mission. */
export interface BookMine {
	best?: BookBest;
	/** False: they played it, and no finished run of theirs counts. */
	finished: boolean;
	/** Absent with 5 stars, and before the first finished run. */
	next?: BookNext;
	/** The star counts whose chest they got, lowest first. */
	paid: number[];
	/** The most stars of a run that pays chests: they played enough of its waves. */
	payable: number;
	/** The most stars of a ranked run; 0 without any. */
	stars: number;
}

export interface BookMission {
	/** Absent for a mission that is part of the 100%. */
	extra?: BookExtraReason;
	/** Its popfile name, lower case, as the records pages have it. */
	id: string;
	/** Absent when they never played it. */
	mine?: BookMine;
	name: string;
	tier: MissionTier;
	/** `null` when nobody knows it yet. */
	waves: number | null;
}

/** The chest for 5 stars on every mission of a map. */
export interface BookMapChest {
	earned: boolean;
	/** Missions whose chest for 5 stars they do not have yet. */
	left: number;
}

export interface BookMap {
	/** `null` for a map with too few missions to have one. */
	chest: BookMapChest | null;
	/** Map name, lower case. */
	map: string;
	/** Easiest first; the ones that do not count last. */
	missions: BookMission[];
}

/** Done of all. */
export interface BookCount {
	done: number;
	of: number;
}

export interface MissionBookTotals {
	fiveStars: BookCount;
	mapChests: BookCount;
	missions: BookCount;
	starChests: BookCount;
}

export interface MissionBook {
	/** Finished missions that are not part of the 100%. */
	extraFinished: number;
	/** Every map with missions, by name. */
	maps: BookMap[];
	owner: { avatar: string; isOwner: boolean; name: string; steamId: string };
	totals: MissionBookTotals;
}

/**
 * The chest for so many stars: `earned`; `owed`, it is paid within the hour;
 * `waves`, they have the stars and played too few waves of that run; `missing`.
 */
export type BookChestState = "earned" | "missing" | "owed" | "waves";

export function bookChestState(
	mine: Pick<BookMine, "paid" | "payable" | "stars"> | undefined,
	star: BookStar
): BookChestState {
	if (!mine) {
		return "missing";
	}
	if (mine.paid.includes(star)) {
		return "earned";
	}
	if (star <= mine.payable) {
		return "owed";
	}
	return star <= mine.stars ? "waves" : "missing";
}

/** What a map or the whole book comes to, without the missions that do not count. */
export function bookTotals(maps: readonly BookMap[]): MissionBookTotals {
	const counted = maps.flatMap(({ missions }) =>
		missions.filter(({ extra }) => extra === undefined)
	);
	const chests = maps.flatMap(({ chest }) => (chest ? [chest] : []));
	const of = counted.length;
	return {
		fiveStars: {
			done: counted.filter(({ mine }) => (mine?.stars ?? 0) >= BOOK_MOST_STARS)
				.length,
			of,
		},
		mapChests: {
			done: chests.filter(({ earned }) => earned).length,
			of: chests.length,
		},
		missions: { done: counted.filter(({ mine }) => mine?.finished).length, of },
		starChests: {
			done: counted.reduce(
				(sum, { mine }) =>
					sum + BOOK_STARS.filter((star) => mine?.paid.includes(star)).length,
				0
			),
			of: of * BOOK_STARS.length,
		},
	};
}
