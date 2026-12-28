// titan-plus: who may wear which lost trail (titantf/titan#1817). The unusual hat effects are free for
// everyone; the unusual taunt effects and the whole "special" point need Titan+. The menu, the spawn and the
// copy all ask Lost_ValueNeedsPlus; the server applies the same rule when it saves (lostTrailNeedsPlus in
// @hype/game-contract lost-trail-options.ts).
// No game calls here, so tests/test-titan-plus.sp can include it.

#define LOST_PARTICLE_POINTS 6 // the points on the body; the seventh, "special", is at the feet

/**
 * True when `value` needs Titan+. `special`: it is for the special point. `index` is its place in the particle
 * list (-1: not in it) and `tauntFrom` the first taunt effect there. Off is always free, and "Random" on a
 * particle point is too: Lost_RollSize keeps its picks to the effects the player may wear.
 */
bool Lost_ValueNeedsPlus(bool special, const char[] value, int index, int tauntFrom)
{
	if (value[0] == '\0')
	{
		return false;
	}
	if (special)
	{
		return true;
	}
	return !StrEqual(value, "Random") && (index < 0 || index >= tauntFrom);
}

/** How many effects from the start of the particle list a random pick may take: hat effects come first. */
int Lost_RollSize(bool plus, int tauntFrom, int total)
{
	return plus ? total : tauntFrom;
}

/**
 * Particle points one player without Titan+ may show when `wearers` of them share `limit` points: all six
 * while there is room, never less than one. A `limit` of 0 is no limit.
 */
int Lost_PointShare(int limit, int wearers)
{
	if (limit <= 0 || wearers <= 1)
	{
		return LOST_PARTICLE_POINTS;
	}
	int share = limit / wearers;
	if (share < 1)
	{
		return 1;
	}
	return share > LOST_PARTICLE_POINTS ? LOST_PARTICLE_POINTS : share;
}

/**
 * Lost trail points one player may show when `limit` Unusual effects fit on a player and their own Unusual
 * items take `items` of them (#4622): none when the items fill it. A `limit` of 0 is no limit.
 */
int Lost_PlayerRoom(int limit, int items)
{
	int all = LOST_PARTICLE_POINTS + 1;
	if (limit <= 0 || limit - items >= all)
	{
		return all;
	}
	return limit > items ? limit - items : 0;
}
