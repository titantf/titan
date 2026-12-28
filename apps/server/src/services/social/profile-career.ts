// The profile's Statistics numbers (profiles.php Statistics tab): career,
// combat, Mann vs. Machine, events and dodgeball, from the profile itself.
import { hoursPlayed } from "@hype/contracts/achievements";
import { playedDodgeballS2 } from "@hype/contracts/dodgeball-rating";

import { type CareerLevel, careerLevel } from "../core/shown-level";
import { contractsCompleted } from "../stats/contracts-done";
import type { ProfileDocLean } from "./profiles";

export type ProfileStats = CareerLevel & {
	/**
	 * Contracts completed (#1331): finished contract runs plus the legacy
	 * quests (daily contracts), one number now that quests are retired.
	 */
	contractsCompleted: number;
	credits: number;
	deaths: number;
	dodgeball: {
		s1: { rating: number; topSpeed: number };
		s2: { rating: number; seasonHigh: number; topSpeed: number };
	};
	events: {
		killingCamp: number;
		summerChallenge: number;
		tourOfDestruction: number;
	};
	gems: number;
	/** Legacy Hours Played (mostactive total), 1 dp; null when never tracked. */
	hoursPlayed: number | null;
	kdr: number;
	kills: number;
	/** Deprecated (#1331): the legacy quests alone; show contractsCompleted. */
	questsCompleted: number;
	robotAssists: number;
	robotDeaths: number;
	robotKills: number;
	roundsWon: number;
	xp: number;
};

/** Season 2; the start rating of somebody who never played it is 0, no record. */
function dodgeballS2(
	stats: Partial<NonNullable<ProfileDocLean["stats"]>>
): ProfileStats["dodgeball"]["s2"] {
	const rating = stats.srDodgeballS2 ?? 0;
	const seasonHigh = stats.shDodgeballS2 ?? 0;
	return {
		rating: playedDodgeballS2(rating, seasonHigh) ? rating : 0,
		seasonHigh,
		topSpeed: stats.speedDodgeballS2 ?? 0,
	};
}

/** The profile's stats; `contractRuns`: its finished contract runs. */
export function buildStats(
	profile: ProfileDocLean,
	playtimeSeconds: number | null,
	contractRuns: number
): ProfileStats {
	const stats = profile.stats ?? {};
	const kills = stats.kills ?? 0;
	const deaths = stats.deaths ?? 0;
	const score = profile.score ?? 0;
	return {
		contractsCompleted: contractsCompleted(contractRuns, stats.questsCompleted),
		credits: profile.credits ?? 0,
		deaths,
		dodgeball: {
			s1: {
				rating: stats.srDodgeball ?? 0,
				topSpeed: stats.speedDodgeball ?? 0,
			},
			s2: dodgeballS2(stats),
		},
		events: {
			killingCamp: stats.battlepassKillingCamp ?? 0,
			summerChallenge: stats.summerChallenge ?? 0,
			tourOfDestruction: stats.battlepassTourOfDestruction ?? 0,
		},
		gems: profile.gems ?? 0,
		hoursPlayed: playtimeSeconds === null ? null : hoursPlayed(playtimeSeconds),
		// Legacy: KDR = kills / max(deaths, 1), 3 dp.
		kdr: Math.round((kills / Math.max(deaths, 1)) * 1000) / 1000,
		kills,
		...careerLevel(profile),
		questsCompleted: stats.questsCompleted ?? 0,
		robotAssists: stats.robotAssists ?? 0,
		robotDeaths: stats.robotDeaths ?? 0,
		robotKills: stats.robotKills ?? 0,
		roundsWon: stats.roundsWon ?? 0,
		xp: score,
	};
}
