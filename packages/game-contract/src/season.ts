// Season level curve, shared by the server (season section, leaderboards,
// badges), the website (through the API) and the game (`season` section).
//
// Level n needs 1000 + 250 * (n - 1) XP to reach level n + 1. Every player
// starts a season at level 1 with 0 XP. There is no cap.
//
//   level 1 -> 2: 1000 XP, level 2 -> 3: 1250 XP, level 3 -> 4: 1500 XP, ...
//   total XP to reach level n: xpForLevel(n) = 1000 (n - 1) + 125 (n - 1)(n - 2)

/** XP needed to go from level 1 to level 2. */
export const SEASON_LEVEL_BASE_XP = 1000;
/** Extra XP each further level needs. */
export const SEASON_LEVEL_STEP_XP = 250;
/**
 * Season levels that earn a milestone badge at season end (the highest one
 * reached), sized for 1-month seasons.
 */
export const SEASON_LEVEL_MILESTONES = [5, 15, 30, 50] as const;
export type SeasonLevelMilestone = (typeof SEASON_LEVEL_MILESTONES)[number];

const whole = (xp: number): number =>
	Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;

/** XP needed to go from `level` to `level + 1`. */
export function xpToNextLevel(level: number): number {
	const n = Math.max(1, Math.floor(level));
	return SEASON_LEVEL_BASE_XP + SEASON_LEVEL_STEP_XP * (n - 1);
}

/** Total season XP at which `level` is reached (level 1 = 0 XP). */
export function xpForLevel(level: number): number {
	const k = Math.max(1, Math.floor(level)) - 1;
	return SEASON_LEVEL_BASE_XP * k + (SEASON_LEVEL_STEP_XP * k * (k - 1)) / 2;
}

/** Season level for a total season XP (1 at 0 XP, no cap). */
export function levelFromXp(xp: number): number {
	const total = whole(xp);
	// Solve xpForLevel(k + 1) <= total for the largest k, then fix rounding.
	const a = SEASON_LEVEL_STEP_XP / 2;
	const b = SEASON_LEVEL_BASE_XP - SEASON_LEVEL_STEP_XP / 2;
	let k = Math.floor((-b + Math.sqrt(b * b + 4 * a * total)) / (2 * a));
	while (k > 0 && xpForLevel(k + 1) > total) {
		k -= 1;
	}
	while (xpForLevel(k + 2) <= total) {
		k += 1;
	}
	return k + 1;
}

export interface SeasonLevelProgress {
	level: number;
	/** 0..1 share of the current level done. */
	progress: number;
	/** XP the current level needs in total to reach the next one. */
	xpForNextLevel: number;
	/** XP earned inside the current level. */
	xpIntoLevel: number;
}

/** Level, XP inside the level and XP the level needs, for a total season XP. */
export function progressInLevel(xp: number): SeasonLevelProgress {
	const total = whole(xp);
	const level = levelFromXp(total);
	const xpIntoLevel = total - xpForLevel(level);
	const xpForNextLevel = xpToNextLevel(level);
	return {
		level,
		progress: xpIntoLevel / xpForNextLevel,
		xpForNextLevel,
		xpIntoLevel,
	};
}
