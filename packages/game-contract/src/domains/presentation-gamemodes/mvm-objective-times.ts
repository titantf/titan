// Star times for missions whose file says nothing of their length (#7008).
// A Machine Attacks episode is a story with objectives: robots come as the team
// moves on, so its times are a list, worked out from 226 finished runs of
// December 2026 and the steps of each episode. Any other mission that no server
// has loaded with players yet gets the usual length of its difficulty and number
// of waves. Both are only the start: recorded clears take over step by step
// (`mvmStarPlan`). They never make a mission too short (`isShortMission`).
import { MVM_ESTIMATE, type MvmLoad, type MvmWaveLoad } from "./mvm-estimate";
import { type MvmStarTimes, perStar } from "./mvm-rating";

/** The team size the times of the list are for. */
const LISTED_TEAM = 4;

/**
 * How much the team size changes the time of an episode: one player needs about
 * 25% more than four, eight players need 10% less.
 */
const TEAM_POWER = -0.16;

/** Seconds for 5, 4, 3 and 2 stars with four players at normal difficulty. */
const EPISODES: Readonly<Record<string, MvmStarTimes>> = {
	ep1: [540, 795, 855, 1575],
	ep2: [645, 735, 945, 1530],
	ep3: [80, 115, 165, 230],
	ep4: [675, 780, 1050, 2010],
	ep5: [290, 430, 600, 860],
	ep6: [870, 1035, 1530, 2610],
	/** One finished run so far: the widest guess of the list. */
	ep7: [1020, 1200, 1560, 2400],
	/** Ten waves. */
	ep8: [1935, 2235, 2790, 3870],
	ep9: [390, 400, 410, 435],
	ep10: [930, 1065, 1290, 2100],
	ep10b: [1605, 1845, 2250, 3210],
	ep11: [735, 855, 1020, 2010],
	ep12: [435, 570, 615, 855],
	ep12b1: [190, 245, 365, 480],
	ep12b2: [110, 135, 225, 320],
	ep12b3: [175, 205, 245, 345],
	ep13: [660, 795, 915, 1830],
	ep14: [1305, 1485, 2130, 3480],
	ep15: [1650, 1905, 2310, 3375],
	ep16: [765, 945, 1170, 1980],
	ep16b: [690, 855, 990, 1365],
};

/** Episodes that end on a clock of the story: the same for every team and difficulty. */
const ON_A_CLOCK: ReadonlySet<string> = new Set(["ep9"]);

/**
 * How much longer an episode takes in a harder mode (#7006) until that mode has
 * clears. Only for this list: times worked out from robots need no factor, the
 * robots of a harder mode already have its health.
 */
export const MVM_OBJECTIVE_MODES = { hard: 1.15, nightmare: 1.35 } as const;

/** "mvm_ma_ep12b1_3_v3_nor_default": the version of a map changes, its episode does not. */
const EPISODE = /^mvm_ma_(ep\d+(?:b\d*)?)_/i;

const episodeOf = (mission: string): string | null => {
	const episode = EPISODE.exec(mission)?.[1]?.toLowerCase();
	return episode !== undefined && Object.hasOwn(EPISODES, episode)
		? episode
		: null;
};

const teamFactor = (teamSize: number) =>
	(Math.max(1, teamSize) / LISTED_TEAM) ** TEAM_POWER;

const rounded = (seconds: number) =>
	Math.round(seconds / MVM_ESTIMATE.roundSec) * MVM_ESTIMATE.roundSec;

/**
 * How long a team of this size takes, as a multiple of a team of four; null for a
 * mission without objectives. Runs of every team size count together there: each
 * one divided by this.
 */
export function objectiveTeamFactor(
	mission: string,
	teamSize: number
): number | null {
	const episode = episodeOf(mission);
	if (episode === null) {
		return null;
	}
	return ON_A_CLOCK.has(episode) ? 1 : teamFactor(teamSize);
}

/** The star times of an episode, or null for any other mission. */
export function objectiveStarTimes(
	mission: string,
	teamSize: number,
	runMode?: keyof typeof MVM_OBJECTIVE_MODES
): MvmStarTimes | null {
	const episode = episodeOf(mission);
	const times = episode === null ? undefined : EPISODES[episode];
	const team = objectiveTeamFactor(mission, teamSize);
	if (episode === null || !times || team === null) {
		return null;
	}
	const harder = runMode ? MVM_OBJECTIVE_MODES[runMode] : 1;
	const factor = ON_A_CLOCK.has(episode) ? 1 : team * harder;
	return perStar((i) => rounded(times[i] * factor));
}

/**
 * The expected seconds of a wave per difficulty, and of a mission that is one
 * long wave: the middle of the 378 missions the servers could read by January
 * 2027.
 */
const WAVE_SEC: ReadonlyMap<string, number> = new Map([
	["666", 155],
	["advanced", 150],
	["expert", 155],
	["intermediate", 115],
	["normal", 130],
]);
const OTHER_WAVE_SEC = 135;
const ONE_WAVE_SEC = 720;

/** The usual star times of a mission of which only the difficulty and the waves are known. */
export function typicalStarTimes({
	teamSize,
	tier,
	waves,
}: {
	teamSize: number;
	tier: string;
	waves: number;
}): MvmStarTimes {
	const expected =
		waves === 1 ? ONE_WAVE_SEC : waves * (WAVE_SEC.get(tier) ?? OTHER_WAVE_SEC);
	return perStar((i) =>
		rounded(expected * teamFactor(teamSize) * MVM_ESTIMATE.starFactors[i])
	);
}

/** The team a mission file is made for. */
const FULL_TEAM = 6;

/**
 * The robots of a mission as the servers set them without x1000, for a mission
 * that was only loaded with another team size or difficulty: 10% health for each
 * player more or less than six, and fewer plain robots for a small team
 * (titan-mvm/scale.sp).
 */
export function normalLoad(
	waves: readonly MvmWaveLoad[],
	teamSize: number
): MvmLoad {
	const percent = 100 + (teamSize - FULL_TEAM) * 10;
	return {
		healthPercent: Math.max(10, percent),
		keepPercent: Math.min(100, Math.max(25, percent)),
		tankPercent: 100,
		waves: [...waves],
	};
}
