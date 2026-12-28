// The one list of MvM missions (#4160): the record of each mission and what a
// player has on it, to search, filter and sort. No zod here: the site imports it.
// GET /api/stats/leaderboards/missions/list, and with a player's own progress
// GET /api/social/profiles/:steamId/missions/list
import {
	BOOK_MOST_STARS,
	BOOK_STARS,
	type BookExtraReason,
	type BookMapChest,
	type BookMine,
	type BookMission,
	type MissionBook,
	type MissionBookTotals,
} from "./mission-book";
import type { MissionTier } from "./staff-map-pools";

/** Orders of the missions themselves. */
export const MISSION_LIST_SORTS = [
	"runs",
	"newest",
	"time",
	"waves",
	"tier",
	"name",
] as const;

/** Orders by what the player has: only in a list with one. */
export const MISSION_OWN_SORTS = ["next", "stars", "rank"] as const;

export type MissionOwnSort = (typeof MISSION_OWN_SORTS)[number];
export type MissionListSort =
	| (typeof MISSION_LIST_SORTS)[number]
	| MissionOwnSort;

/** Under its map, or every mission in one list. */
export const MISSION_LIST_GROUPS = ["map", "none"] as const;
export type MissionListGroup = (typeof MISSION_LIST_GROUPS)[number];

/** Whether anybody has a ranked time on it. */
export const MISSION_LIST_RECORDS = ["with", "without"] as const;
export type MissionListRecords = (typeof MISSION_LIST_RECORDS)[number];

/** What the player still has to do on a mission. */
export const MISSION_STATES = [
	"unfinished",
	"stars",
	"chests",
	"complete",
] as const;
export type MissionState = (typeof MISSION_STATES)[number];

/** Finished with 5 stars and all four star chests. */
export const isComplete = ({ mine }: Pick<BookMission, "mine">): boolean =>
	mine?.finished === true &&
	mine.stars >= BOOK_MOST_STARS &&
	mine.paid.length >= BOOK_STARS.length;

/** A mission that is not part of the 100% is in none of the states. */
export function inMissionState(
	{ extra, mine }: Pick<BookMission, "extra" | "mine">,
	state: MissionState
): boolean {
	if (extra) {
		return false;
	}
	if (state === "unfinished") {
		return !mine?.finished;
	}
	if (state === "stars") {
		return (mine?.stars ?? 0) < BOOK_MOST_STARS;
	}
	return state === "complete"
		? isComplete({ mine })
		: (mine?.paid.length ?? 0) < BOOK_STARS.length;
}

/** The fastest ranked run of a mission. */
export interface MissionListRecord {
	/** ISO time it was finished. */
	at: string;
	/** Known to the millisecond; absent: whole seconds. */
	exact?: true;
	extended: boolean;
	seconds: number;
	/** The most stars of a run on the same board; absent when none has any. */
	stars?: number;
	x1000: boolean;
}

/** What the player has on a mission. */
export interface MissionListMine extends BookMine {
	/** The place of their team on the board of `best`, 1 for the record. */
	rank?: number;
}

export interface MissionListItem {
	/** Why it is not part of a player's 100%; absent for one that is. */
	extra?: BookExtraReason;
	/** Its popfile name, lower case, as in its address. */
	id: string;
	map: string;
	/** Absent when the player never played it, and in a list without one. */
	mine?: MissionListMine;
	name: string;
	/** Absent when nobody has a ranked time. */
	record?: MissionListRecord;
	/** Ranked runs. */
	runs: number;
	tier: MissionTier;
	/** `null` when nobody knows it yet. */
	waves: number | null;
}

/** A map of the page, in a list grouped by map. */
export interface MissionListMap {
	/** `null` without a player, and for a map with too few missions for one. */
	chest: BookMapChest | null;
	map: string;
	/** What the player has of the whole map; absent without a player. */
	totals?: MissionBookTotals;
}

/** How many missions a choice would show, with the other choices as they are. */
export interface MissionListFacet {
	count: number;
	value: string;
}

export const MISSION_LIST_FILTERS = [
	"live",
	"map",
	"mode",
	"records",
	"tier",
	"waves",
	"yours",
] as const;
export type MissionListFilter = (typeof MISSION_LIST_FILTERS)[number];

/** The player of the list. */
export interface MissionListOwn
	extends Pick<MissionBook, "extraFinished" | "owner" | "totals"> {}

export interface MissionList {
	/** The choices that show at least one mission. */
	facets: Record<MissionListFilter, MissionListFacet[]>;
	items: MissionListItem[];
	/** The maps of `items` in their order; empty in one list. */
	maps: MissionListMap[];
	/** `null` in the list that everybody sees. */
	own: MissionListOwn | null;
	page: number;
	pages: number;
	/** Missions that fit. */
	total: number;
}
