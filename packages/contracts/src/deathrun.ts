// Wire shapes of the Deathrun records (#4164):
// GET /api/stats/leaderboards/deathrun (everybody's best times) and
// GET /api/social/profiles/:steamId/deathrun (the ones of one player).
import type { PlayerRef } from "./stats";

/** How strong the weapons of a run were. Each has records of its own. */
export const DEATHRUN_GROUPS = {
	normal: "Normal weapons",
	x10: "x10 weapons",
	x1000: "x1000 weapons",
} as const;
export type DeathrunGroup = keyof typeof DEATHRUN_GROUPS;

/**
 * `normal`: a player was Death and could use the traps. `free`: a free run, or
 * a round without a player as Death.
 */
export const DEATHRUN_RUNS = {
	free: "Free runs",
	normal: "Runs with a Death",
} as const;
export type DeathrunRuns = keyof typeof DEATHRUN_RUNS;

export const DEATHRUN_SORTS = {
	fastest: "Fastest first",
	newest: "Newest first",
} as const;
export type DeathrunSort = keyof typeof DEATHRUN_SORTS;

/** The best time of one player on a map, with one kind of weapons and runs. */
export interface DeathrunRecord {
	/** ISO time of the finish. */
	date: string;
	/** How often they finished the map like this. */
	finishes: number;
	group: DeathrunGroup;
	map: string;
	ms: number;
	/** Null for a SteamID with no site profile. */
	player: PlayerRef | null;
	/** Its place among everybody's best times like it, 1 for the record. */
	rank: number;
	runs: DeathrunRuns;
	/** Null when the server is not known any more. */
	server: { id: string | null; name: string } | null;
	steamId: string;
}

export interface DeathrunRecordList {
	items: DeathrunRecord[];
	/** Every map with a time, of the `player` when one is asked for. */
	maps: string[];
	page: number;
	pages: number;
	/** Every server with a time. */
	servers: { id: string; name: string }[];
	total: number;
}
