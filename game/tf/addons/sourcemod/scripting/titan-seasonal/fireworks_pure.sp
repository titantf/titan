// titan-seasonal: the pure part of the MvM victory fireworks
// (titantf/titan#1328, #1524): their caps and when they open, go on and end.
// Included by titan-seasonal.sp and by tests/test-titan-seasonal.sp
// (`bun run game:test:sm`). Needs <sourcemod> first.

#define FW_SPEED           1100.0  // a shell's climb, units per second
#define FW_PER_FIREWORK    3       // a shell, then its burst and its glow
#define FW_BURST_LIFE      3.0

#define VICTORY_SECONDS    12      // the full opening lasts this long at most
#define VICTORY_MAX_BURSTS 24      // and launches this many fireworks at most
#define VICTORY_MAX_SHELLS 4
#define VICTORY_MAX_LIVE   15
#define VICTORY_RADIUS     700.0   // launch spots this far from a RED player or spawn at most
#define VICTORY_HEIGHT     1000.0  // and burst this high over the ground at most

// After the opening: one firework at a time, the last one gone before the next.
#define VICTORY_STEADY_LIVE FW_PER_FIREWORK
#define VICTORY_STEADY_MIN  5.0    // seconds between two fireworks
#define VICTORY_STEADY_MAX  8.0
#define VICTORY_STEADY_LOUD 3      // only every third one bangs, softly
#define VICTORY_FOREVER     0x7FFFFFFF // "until": the mission or the map ends it

enum FwStep
{
	FwStep_Opening,
	FwStep_Steady,
	FwStep_Done
}

/** Where a victory show stands: the opening ends by time or by its cap, the rest by `until`. */
FwStep Fw_VictoryStep(int now, int openUntil, int until, int launched)
{
	if (now >= until)
	{
		return FwStep_Done;
	}
	if (now < openUntil && launched < VICTORY_MAX_BURSTS)
	{
		return FwStep_Opening;
	}
	return until > openUntil ? FwStep_Steady : FwStep_Done;
}

/**
 * A new wave setup began: the round is in setup now and was not before. The
 * opening only watches, since a win itself can leave the round in setup.
 */
bool Fw_SetupBegan(bool steady, bool before, bool now)
{
	return steady && now && !before;
}

/** Another mission is loaded (an unknown name on either side says nothing). */
bool Fw_MissionChanged(const char[] before, const char[] now)
{
	return before[0] != '\0' && now[0] != '\0' && !StrEqual(before, now, false);
}
