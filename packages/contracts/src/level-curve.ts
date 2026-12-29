/**
 * The career level curve: the only copy for the API and the website. The game
 * mirrors it in include/titan/level-curve.inc. Imports only ./level-tiers
 * (itself import free), so a client component can use it.
 */
import { LEVEL_TIERS, tierOfLevel, tierOfXp } from "./level-tiers";

/**
 * Legacy level curve (inc/functions.php `CalculateLevel`): one level per
 * 1 000 XP up to 25 000 XP (minimum level 1), then one per 20 000. From level
 * 10 000 a level takes more (#134, `LEVEL_TIERS`).
 */
export const LEVEL_CURVE = {
	linearPerLevel: 1000,
	linearUntil: 25_000,
	perLevelAfter: LEVEL_TIERS[0].perLevel,
} as const;

/**
 * XP ≤ 25,000 → floor(XP / 1000) (minimum 1); otherwise the tier's first level
 * plus one for every full `perLevel` XP past its start.
 */
export function calculateLevel(score: number): number {
	const xp = Math.max(0, Math.floor(score || 0));
	const { linearPerLevel, linearUntil } = LEVEL_CURVE;
	if (xp <= linearUntil) {
		return Math.max(1, Math.floor(xp / linearPerLevel));
	}
	const tier = tierOfXp(xp);
	return tier.level + Math.floor((xp - tier.xp) / tier.perLevel);
}

/** XP where `level` starts: `calculateLevel(xpForLevel(n)) === n`. */
export function xpForLevel(level: number): number {
	const { linearPerLevel, linearUntil } = LEVEL_CURVE;
	const whole = Math.max(1, Math.floor(level));
	if (whole <= linearUntil / linearPerLevel) {
		return whole <= 1 ? 0 : whole * linearPerLevel;
	}
	const tier = tierOfLevel(whole);
	return tier.xp + (whole - tier.level) * tier.perLevel;
}
