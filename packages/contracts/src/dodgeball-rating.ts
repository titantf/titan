// Dodgeball season 2 ratings on Profile.stats: which ones are a result.

/** The season 2 rating an imported Titan 2 profile has before its first game. */
export const DODGEBALL_START_RATING = 1600;

/**
 * Did the player get this season 2 rating by playing? The start rating without
 * a season high is what somebody has who never played (#3241).
 */
export const playedDodgeballS2 = (
	rating: number,
	seasonHigh: number
): boolean => rating !== DODGEBALL_START_RATING || seasonHigh > 0;
