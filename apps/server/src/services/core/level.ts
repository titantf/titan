import {
	calculateLevel,
	LEVEL_CURVE,
	xpForLevel,
} from "@hype/contracts/level-curve";
import { LEVEL_TIERS, tierOfXp } from "@hype/contracts/level-tiers";

// The curve itself is shared with the website.
export {
	calculateLevel,
	LEVEL_CURVE,
	xpForLevel,
} from "@hype/contracts/level-curve";

/**
 * The level of all players' XP together (statistics page). No player: it stays
 * on the flat 20 000 XP a level, so the steeper tiers do not lower it.
 */
export function communityLevel(score: number): number {
	const { linearUntil, perLevelAfter } = LEVEL_CURVE;
	return score <= linearUntil
		? calculateLevel(score)
		: LEVEL_TIERS[0].level + Math.floor((score - linearUntil) / perLevelAfter);
}

/**
 * The level, the XP earned inside it and the XP the whole level takes. Level 1
 * spans 0–1 999 XP because the curve's minimum level is 1, and level 25 spans
 * 20 000 from exactly 25 000 XP on. A tier's first level has the tier's span.
 */
export function levelXp(score: number): {
	into: number;
	level: number;
	span: number;
} {
	const xp = Math.max(0, Math.floor(score || 0));
	const level = calculateLevel(xp);
	const { linearPerLevel, linearUntil } = LEVEL_CURVE;
	let span = tierOfXp(xp).perLevel;
	if (xp < linearUntil) {
		span = level <= 1 ? 2 * linearPerLevel : linearPerLevel;
	}
	return { into: xp - xpForLevel(level), level, span };
}

/** Level and 0..1 progress inside it (rounded to 4 dp). */
export function levelProgress(score: number): {
	level: number;
	progress: number;
} {
	const { into, level, span } = levelXp(score);
	return { level, progress: Math.round((into / span) * 10_000) / 10_000 };
}
