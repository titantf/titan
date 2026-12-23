// titan-missions: when a contract's point plays which sound (#1570). Pure rules
// (no game calls), so tests/test-titan-missions-sq-pointsound.sp
// includes them. A point is held by nobody (0), by a team (2 RED, 3 BLU) or is
// contested; a sound marks a change and never a tick.

#define SQ_POINT_CONTESTED 1      // the state while both teams are on the point

#define SQ_POINT_QUIET 0          // no sound
#define SQ_POINT_START 1          // a team starts, or goes on, capturing
#define SQ_POINT_BLOCKED 2        // contested
#define SQ_POINT_FALLBACK 3       // nobody is capturing any more

#define SQ_POINT_GAP 2.0          // least seconds between two sounds of one point

/** The state of a point: `holder` is the team capturing it (0 nobody). */
stock int SideQuest_PointState(int holder, bool contested)
{
	return contested ? SQ_POINT_CONTESTED : holder;
}

/**
 * The sound for a point that last sounded in state `last` and is in `now`,
 * `since` seconds after that sound. A flip within SQ_POINT_GAP waits; when the
 * point is back by then, it stays silent.
 */
stock int SideQuest_PointChange(int last, int now, float since)
{
	if (last == now || since < SQ_POINT_GAP)
	{
		return SQ_POINT_QUIET;
	}
	if (now == SQ_POINT_CONTESTED)
	{
		return SQ_POINT_BLOCKED;
	}
	return now == 0 ? SQ_POINT_FALLBACK : SQ_POINT_START;
}

/** Kinds whose end is a point taken, held or reached; the other kinds keep the generic end sounds. */
stock bool SideQuest_PointKind(int kind)
{
	switch (kind)
	{
		case SQ_KIND_CAPTURE, SQ_KIND_ESCORT, SQ_KIND_DEFEND, SQ_KIND_EXTRACT, SQ_KIND_HOTZONE, SQ_KIND_CRATE,
			SQ_KIND_CART, SQ_KIND_DEFUSE, SQ_KIND_SUPPLY, SQ_KIND_HEIST:
		{
			return true;
		}
	}
	return false;
}

/**
 * Whether a won contract ends with the capture sound. In a race the clock can
 * also give the win to the team that got further (`timeUp`, with `percent` of
 * the way): then no point was taken. The hot zone and the held spots are won
 * at the clock.
 */
stock bool SideQuest_PointWon(int kind, bool race, bool timeUp, float percent)
{
	if (!SideQuest_PointKind(kind))
	{
		return false;
	}
	if (!race || !timeUp || kind == SQ_KIND_HOTZONE || kind == SQ_KIND_DEFEND)
	{
		return true;
	}
	return kind != SQ_KIND_HEIST && percent >= 100.0; // the heist scores seconds, not percent
}

/** The announcer waits while a real point, flag or round of the match was heard within `quiet` seconds. */
stock bool SideQuest_PointMaySpeak(float now, float realAt, float quiet)
{
	return realAt <= 0.0 || now < realAt || now - realAt >= quiet;
}
