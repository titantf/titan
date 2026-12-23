// titan-seasonal: the MvM victory show (titantf/titan#1328, #1524), played with
// the shells and particles of fireworks.sp: a full opening, then one firework
// at a time until the mission or the map changes. victory.sp says when a
// mission is won and when it is over; fireworks_pure.sp holds the caps.

#define VICTORY_LOG_EVERY  300     // a running victory show logs its numbers this often (seconds)

static bool s_bFwTest;      // sm_fireworks_test: goes on with nobody on RED
static int s_iFwStarted;    // unix time a victory show began
static int s_iFwOpenUntil;  // and its opening ends
static int s_iFwNextLog;
static float s_fFwNext;     // game time of the next steady firework
static char s_sFwLabel[32]; // a victory show in the log: "mission won" or "test"

/**
 * A victory show around the RED team (titantf/titan#1328, #1524), logged as
 * `label` ("mission won", "test") with what started it in `source` (the
 * event, the relay or the admin): the full opening, then the steady rhythm for
 * `seconds` in all, or until the mission or the map changes with
 * VICTORY_FOREVER. False, with the reason in `why` and in the log, when it is
 * left out. A won mission does not need room right now: every firework looks
 * for its own spot and counts the edicts again.
 */
bool Fireworks_StartNearRed(const char[] label, const char[] source, int seconds, char[] why, int whyLen)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	bool forever = seconds == VICTORY_FOREVER;
	if (forever)
	{
		Fireworks_StopNearRed("stopped: a won mission's show takes over");
	}
	int used = Fireworks_EdictsUsed();
	int limit = Fireworks_EdictLimit();
	float pos[3], burstZ;
	if (g_iFwUntil != 0)
	{
		strcopy(why, whyLen, "another fireworks show is running");
	}
	else if (!forever && used > limit)
	{
		Format(why, whyLen, "%d edicts in use, limit %d", used, limit);
	}
	else if (!forever && !Victory_LaunchSpot(pos, burstZ))
	{
		strcopy(why, whyLen, "no RED player or RED spawn with room to fire from");
	}
	else
	{
		why[0] = '\0';
	}
	if (why[0] != '\0')
	{
		LogMessage("fireworks: skipped for safety on %s (%s, %s): %s", map, label, source, why);
		return false;
	}
	strcopy(s_sFwLabel, sizeof(s_sFwLabel), label);
	g_bFwNearRed = true;
	g_bFwSteady = false;
	s_bFwTest = !forever;
	g_iFwLaunched = 0;
	g_iFwSkipped = 0;
	g_iFwMaxShells = VICTORY_MAX_SHELLS;
	g_iFwMaxLive = VICTORY_MAX_LIVE;
	s_iFwStarted = GetTime();
	s_iFwOpenUntil = s_iFwStarted + VICTORY_SECONDS;
	s_iFwNextLog = s_iFwStarted + VICTORY_LOG_EVERY;
	Victory_Watch();
	char length[48];
	if (forever)
	{
		strcopy(length, sizeof(length), "until the mission or the map changes");
	}
	else
	{
		Format(length, sizeof(length), "for %d s", seconds);
	}
	LogMessage("fireworks: %s on %s (%s), show started near RED %s: opening up to %d bursts in %d s, at most %d entities alive, %d edicts in use (limit %d)",
		label, map, source, length, VICTORY_MAX_BURSTS, VICTORY_SECONDS, VICTORY_MAX_LIVE, used, limit);
	Fireworks_Run(forever ? VICTORY_FOREVER : s_iFwStarted + seconds);
	return true;
}

/** A victory show ends and its entities go (a New Year show runs on). */
void Fireworks_StopNearRed(const char[] why)
{
	if (g_bFwNearRed)
	{
		Fireworks_Stop(true, why);
	}
}

/** The map ends: its entities and timers go with it, so a victory show only says so. */
void Fireworks_OnMapEnd()
{
	if (g_bFwNearRed)
	{
		Fireworks_Stop(false, "stopped: map change");
	}
}

/** The victory show's closing log line. */
void Fireworks_LogDone(const char[] how)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	int ran = GetTime() - s_iFwStarted;
	LogMessage("fireworks: %s on %s, %d bursts in %d min %d s, %d left out for safety, %d edicts in use, %s",
		s_sFwLabel, map, g_iFwLaunched, ran / 60, ran % 60, g_iFwSkipped, Fireworks_EdictsUsed(), how);
}

/** A victory show's next moment: stop, open, or go on with one firework at a time. */
void Fireworks_VictoryTick()
{
	char why[64];
	if (Victory_Over(g_bFwSteady, why, sizeof(why)))
	{
		Fireworks_Stop(true, why);
		return;
	}
	int now = GetTime();
	FwStep step = Fw_VictoryStep(now, s_iFwOpenUntil, g_iFwUntil, g_iFwLaunched);
	if (step == FwStep_Done)
	{
		Fireworks_Stop(false, "done");
		return;
	}
	if (step == FwStep_Steady && !g_bFwSteady)
	{
		g_bFwSteady = true;
		g_iFwMaxShells = 1;
		s_fFwNext = GetGameTime() + VICTORY_STEADY_MIN; // the opening's last burst is gone by then
		LogMessage("fireworks: %s, opening done with %d bursts, now one every %.0f to %.0f s, at most %d entities alive",
			s_sFwLabel, g_iFwLaunched, VICTORY_STEADY_MIN, VICTORY_STEADY_MAX, VICTORY_STEADY_LIVE);
	}
	if (!s_bFwTest && !Victory_HasRedHuman())
	{
		Fireworks_Next(1.0); // nobody on RED to see it: wait for someone
		return;
	}
	if (!g_bFwSteady)
	{
		int left = VICTORY_MAX_BURSTS - g_iFwLaunched;
		int salvo = GetRandomInt(1, 2);
		Fireworks_Salvo(salvo < left ? salvo : left);
		Fireworks_Next(GetRandomFloat(0.35, 0.8));
		return;
	}
	if (now >= s_iFwNextLog)
	{
		s_iFwNextLog = now + VICTORY_LOG_EVERY;
		LogMessage("fireworks: %s, %d min so far, %d bursts, %d left out for safety, %d entities alive, %d edicts in use (limit %d)",
			s_sFwLabel, (now - s_iFwStarted) / 60, g_iFwLaunched, g_iFwSkipped, Fireworks_LiveCount(), Fireworks_EdictsUsed(), Fireworks_EdictLimit());
	}
	if (GetGameTime() >= s_fFwNext)
	{
		g_iFwMaxLive = VICTORY_STEADY_LIVE;
		Fireworks_Salvo(1);
		s_fFwNext = GetGameTime() + GetRandomFloat(VICTORY_STEADY_MIN, VICTORY_STEADY_MAX);
	}
	Fireworks_Next(1.0);
}
