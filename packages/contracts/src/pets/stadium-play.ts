// What the holder of a pet stadium has of playing on its map (#6994).

export const STADIUM_PLAY = {
	/**
	 * Every pet inside gets 1 food for this many minutes in which the holder, or
	 * anybody of the guild that holds it, plays on the map. However many of them
	 * play, a minute counts once: the pets still get hungry, half as fast.
	 */
	feedMinutes: 30,
	/** The XP they earn there, in percent more. */
	xpPct: 10,
} as const;
