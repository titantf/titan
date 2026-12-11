// Regional and country leaderboards (/api/stats/leaderboards/*): the scope of
// a player board, the region standings and a player's own standing. The rule
// for which region a player is in lives in ./player-regions.
import type { PlayerRegion } from "./player-regions";
import type { ActivityRow, StandingTopPlayer } from "./stats";

export interface RegionRef {
	id: PlayerRegion;
	name: string;
}

export interface CountryRef {
	/** Upper-case ISO 3166-1 alpha-2 code. */
	code: string;
	name: string;
}

/**
 * Who a player board ranks. `players` is how many players the scope has (every
 * profile for `global`, profiles with a country of the region or the country
 * otherwise): ranks on the board run from 1 inside the scope.
 */
export type BoardScope =
	| { kind: "global"; players: number }
	| { kind: "region"; players: number; region: RegionRef }
	| {
			country: CountryRef;
			kind: "country";
			players: number;
			region: RegionRef | null;
	  };

/** `GET /leaderboards/{overall,casino,dodgeball}?region=|country=`. */
export interface ScopedLeaderboard<Row> {
	items: Row[];
	/** @deprecated alias of `items` (removed after 2027-01-31). */
	rows: Row[];
	scope: BoardScope;
}

/** `GET /leaderboards/activity?region=|country=`. */
export interface ScopedActivityLeaderboard
	extends ScopedLeaderboard<ActivityRow> {
	/** @deprecated always true (the board reads the social and forum data); kept until 2027-03-07. */
	available: boolean;
}

/** `?region=` / `?country=` of the player boards (at most one of the two). */
export interface BoardScopeQuery {
	country?: string;
	region?: PlayerRegion;
}

/** One region of `GET /leaderboards/regions` (regions against each other). */
export interface RegionStandingRow {
	/** Total XP divided by players, rounded. */
	averageScore: number;
	/** Countries of the region that have players. */
	countries: number;
	id: PlayerRegion;
	name: string;
	players: number;
	/** 1 = most total XP. */
	rank: number;
	/** Total XP of the region's players. */
	score: number;
	topPlayer: StandingTopPlayer | null;
}

export interface RegionStandings {
	items: RegionStandingRow[];
}

export interface RankOf {
	rank: number;
	total: number;
}

/**
 * `GET /leaderboards/me`: where the signed-in player stands. Ranks count the
 * players with at least as much XP (the profile page's rule), so players tied
 * on XP share a rank.
 */
export interface PlayerStanding {
	country: CountryRef | null;
	ranking: {
		country: RankOf | null;
		overall: RankOf;
		region: RankOf | null;
	};
	region: RegionRef | null;
	score: number;
	steamId: string;
}

/** Scoped boards show a global rank only inside this many places. */
export const GLOBAL_RANK_CAP = 10_000;
