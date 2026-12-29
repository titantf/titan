// titan-seasonal: the MvM victory show (titantf/titan#1328, #1524, #1540),
// played by the engine of newyear_volley.sp, as full as the New Year's (#1768): a full show with an opening and a
// finale, then light bursts until the mission or the map changes, soft enough
// for voice and the mission vote. victory.sp says when a mission is won and
// when it is over; the bursts and sounds of each part are in
// newyear_show_pure.sp (NyShow_Victory).

#define VICTORY_LOG_EVERY  300     // a running victory show logs its numbers this often (seconds)

static bool s_bFwTest;      // sm_fireworks_test: goes on with nobody on RED
static bool s_bFwSteady;    // the show is past its full part
static int s_iFwStarted;    // unix time a victory show began
static int s_iFwOpenUntil;  // and its full part ends
static int s_iFwNextLog;
static int s_iFwTick;
static char s_sFwLabel[32]; // a victory show in the log: "mission won" or "test"

/**
 * A victory show over the map and the RED team (titantf/titan#1328, #1524), logged as
 * `label` ("mission won", "test") with what started it in `source` (the
 * event, the relay or the admin): the full show, then light bursts for
 * `seconds` in all, or until the mission or the map changes with
 * VICTORY_FOREVER. False, with the reason in `why` and in the log, when it is
 * left out. A won mission does not need room right now: every shell looks for
 * its own spot.
 */
bool Fireworks_StartNearRed(const char[] label, const char[] source, int seconds, char[] why, int whyLen)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	bool forever = seconds == VICTORY_FOREVER;
	if (forever)
	{
		Fireworks_Stop("stopped: a won mission's show takes over"); // a test's, or an item's (#1979)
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
	else if (!forever && !Victory_LaunchSpot(pos, burstZ) && !Sky_LaunchSpot(pos, burstZ))
	{
		strcopy(why, whyLen, "no open sky to fire into, near RED or on the map");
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
	s_bFwSteady = false;
	s_bFwTest = !forever;
	s_iFwStarted = GetTime();
	s_iFwOpenUntil = s_iFwStarted + VICTORY_SECONDS;
	s_iFwNextLog = s_iFwOpenUntil + VICTORY_LOG_EVERY;
	s_iFwTick = 0;
	NYFx_ResetNumbers(NyShow_Victory);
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
	LogMessage("fireworks: %s on %s (%s), show started near RED %s: %d s in full, at most %d particles alive for a player now, %d edicts in use (limit %d)",
		label, map, source, length, VICTORY_SECONDS, NYFx_Budget(NyShow_Victory), used, limit);
	Fireworks_Run(forever ? VICTORY_FOREVER : s_iFwStarted + seconds);
	return true;
}

/** `sm_fireworks_test` is playing. */
bool Fireworks_Testing()
{
	return g_iFwUntil != 0 && !g_bFwItem && s_bFwTest;
}

/** A victory show ends. An item's show (#1979) has its minute whatever the round does. */
void Fireworks_StopNearRed(const char[] why)
{
	if (!g_bFwItem)
	{
		Fireworks_Stop(why);
	}
}

/** The map ends and the timer with it, so a show only says so. */
void Fireworks_OnMapEnd()
{
	Fireworks_Stop("stopped: map change");
}

/** A line of a victory show's numbers since the last such line. */
static void Fireworks_LogNumbers(const char[] what)
{
	char rates[256], load[384], sky[448];
	NYFx_Rates(NyShow_Victory, rates, sizeof(rates));
	NYFx_Load(NyShow_Victory, load, sizeof(load));
	Skybox_Numbers(NyShow_Victory, sky, sizeof(sky));
	LogMessage("fireworks: %s, %s: %s; %s", s_sFwLabel, what, rates, load);
	LogMessage("fireworks: %s: %s", s_sFwLabel, sky);
	NYFx_ResetNumbers(NyShow_Victory);
}

/** The victory show's closing log line. */
void Fireworks_LogDone(const char[] how)
{
	char map[PLATFORM_MAX_PATH], what[PLATFORM_MAX_PATH + 160];
	GetCurrentMap(map, sizeof(map));
	int ran = GetTime() - s_iFwStarted;
	Format(what, sizeof(what), "%s, after %d min %d s on %s, %s part", how, ran / 60, ran % 60, map, s_bFwSteady ? "light" : "full");
	Fireworks_LogNumbers(what);
}

/** A victory show's next eighth of a second: stop, wait, or go on. */
void Fireworks_VictoryTick()
{
	int now = GetTime();
	int since = now - s_iFwStarted;
	char why[64];
	if (s_iFwTick++ % NY_TICKS == 0 && Victory_Over(since >= VICTORY_SETTLE, why, sizeof(why)))
	{
		Fireworks_Stop(why);
		return;
	}
	FwStep step = Fw_VictoryStep(now, s_iFwOpenUntil, g_iFwUntil);
	if (step == FwStep_Done)
	{
		Fireworks_Stop("done");
		return;
	}
	if (step == FwStep_Steady && !s_bFwSteady)
	{
		Fireworks_LogNumbers("full part done, light bursts from here");
		s_bFwSteady = true;
	}
	if (now >= s_iFwNextLog)
	{
		s_iFwNextLog = now + VICTORY_LOG_EVERY;
		char what[32];
		Format(what, sizeof(what), "%d min so far", since / 60);
		Fireworks_LogNumbers(what);
	}
	if ((!s_bFwTest && !Victory_HasHuman()) || NYShow_On())
	{
		return; // nobody on the team to see it, or the New Year show is on: wait
	}
	Volley_Tick(NyShow_Victory, s_bFwSteady ? NyStage_Light : NY_StageAt(since, VICTORY_SECONDS));
}
