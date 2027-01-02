// Wire shapes of the star times on the MvM records pages (#1893). The game
// servers read the same ones for the in-game records (#1913):
// GET /api/stats/leaderboards/missions/stars and /api/game/v1/mvm/star-times.
import type { MissionBestStars } from "./mission-times";

/**
 * The slowest seconds that still get 5, 4, 3 and 2 stars, in that order.
 * Slower is 1 star.
 */
export type MissionStarTimes = [number, number, number, number];

/** The same of one wave, an empty list when nobody knows how long it takes. */
export type MissionWaveTimes = MissionStarTimes | [];

/** The star times of one team size, without run modifiers. */
export interface MissionTeamStars {
	/** Ranked clears the times take into account. */
	clears: number;
	/** The times do not come from real clears alone yet. */
	estimated: boolean;
	teamSize: number;
	/** Of the whole mission. */
	times: MissionStarTimes;
	/** Of each wave, in order; empty when nothing is known of the waves. */
	waves: MissionWaveTimes[];
}

/** How fast a mission must be for its stars, at one difficulty. */
export interface MissionStars {
	/** With the extended upgrades, or without. */
	extended: boolean;
	/** Every difficulty of the mission with star times. */
	groups: { extended: boolean; x1000: boolean }[];
	map: string;
	/** Its popfile name, lower case. */
	mission: string;
	/** Smallest team first; empty while there are no star times. */
	teams: MissionTeamStars[];
	x1000: boolean;
}

/** GET /api/stats/leaderboards/missions/mine: the viewer's best stars. */
export interface MyMissionStars {
	/** The missions with stars or with a chest for them. */
	items: {
		id: string;
		/** The star counts (2 to 5) whose chest they got, lowest first. */
		paid: number[];
		stars: MissionBestStars;
	}[];
}
