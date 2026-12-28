// Goal scaling (MISSION_SCALE in packages/game-contract, stocks and constants
// from <titan/events/quests-law>): the goals follow the humans on RED/BLU who
// are not AFK (#1957).
// They are set when the mission starts and can only go up: the 1 s tick keeps
// the peak humans of the run, and every TITAN_MISSION_SCALE_RAISE_INTERVAL_SECONDS
// a higher peak raises the goals (announced once per raise). Players leaving
// never lower them. missions.complete reports the final goals and the humans
// they are based on; the server checks them against its own session peak.

/**
 * Humans on RED or BLU who play (in Slender only those in the round): no bots,
 * spectators, SourceTV, replay or unassigned. Keeps in g_iPeakAfk the most humans
 * seen who do not play: AFK (#1957), spectating or without a team (#3759). The
 * server sees them too and takes them off its own head-count.
 */
int Scale_CountTeamHumans()
{
	int count = 0;
	int idle = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client) || !SlenderGoal_Counts(client))
		{
			continue;
		}
		int team = GetClientTeam(client);
		bool onTeam = team == view_as<int>(TFTeam_Red) || team == view_as<int>(TFTeam_Blue);
		if (onTeam && !TitanAfk_Is(client))
		{
			count++;
		}
		else
		{
			idle++;
		}
	}
	if (idle > g_iPeakAfk)
	{
		g_iPeakAfk = idle;
	}
	return count;
}

/** "1 player" / "18 players". */
void Scale_PlayersLabel(int humans, char[] out, int maxlen)
{
	Format(out, maxlen, humans == 1 ? "%d player" : "%d players", humans);
}

/** The goal shown in announcements: the objective's goal (single) or the playing-to score. */
int Scale_MainGoal()
{
	return g_bScoring ? g_iPlayingTo : g_Objective[0].points;
}

/** Set every goal for `humans` (the formula only grows with humans). */
static void Scale_Apply(int humans)
{
	g_iGoalHumans = humans;
	if (g_bScoring)
	{
		g_iPlayingTo = TitanMission_PlayingTo(humans);
		return;
	}
	for (int i = 0; i < g_iObjectiveCount; i++)
	{
		g_Objective[i].points = TitanMission_Goal(g_Objective[i].basePoints, humans);
	}
}

/**
 * Server log line for every goal the run sets: "set" at the start, "raised
 * from N" on a raise. The humans are counted live on RED/BLU; the formula
 * clamps them to TITAN_MISSION_SCALE_MIN_HUMANS..MAX_HUMANS.
 */
static void Scale_LogGoal(const char[] change, int humans)
{
	int scaled = TitanMission_ScaleHumans(humans);
	char where[16];
	strcopy(where, sizeof(where), QL_IsSlender() ? "in the round" : "on RED/BLU");
	if (g_bScoring)
	{
		LogMessage("Goal contract %s: playing to %d over %d objectives, for %d players %s (scaled as %d).",
			change, g_iPlayingTo, g_iObjectiveCount, humans, where, scaled);
		return;
	}
	LogMessage("Goal contract %s: goal %d (pool %d) for \"%s\" (%s), for %d players %s (scaled as %d).",
		change, g_Objective[0].points, g_Objective[0].basePoints, g_Objective[0].name, g_Objective[0].key, humans, where, scaled);
}

/** Mission start (after the draw): goals for the humans on the teams now. */
void Scale_Start()
{
	g_iPeakAfk = 0;
	g_iPeakHumans = Scale_CountTeamHumans();
	Scale_Apply(g_iPeakHumans);
	g_flNextRaise = GetEngineTime() + float(TITAN_MISSION_SCALE_RAISE_INTERVAL_SECONDS);
	Scale_LogGoal("set", g_iPeakHumans);
}

void Scale_Reset()
{
	g_iGoalHumans = 0;
	g_iPeakHumans = 0;
	g_iPeakAfk = 0;
	g_flNextRaise = 0.0;
}

/** 1 s tick while a mission runs: track the peak, raise the goals on schedule. */
void Scale_Tick()
{
	int humans = Scale_CountTeamHumans();
	if (humans > g_iPeakHumans)
	{
		g_iPeakHumans = humans;
	}
	if (GetEngineTime() < g_flNextRaise)
	{
		return;
	}
	g_flNextRaise = GetEngineTime() + float(TITAN_MISSION_SCALE_RAISE_INTERVAL_SECONDS);
	if (g_iPeakHumans <= g_iGoalHumans)
	{
		return;
	}
	// A completed objective stays completed: a team already at or past the
	// current goal wins with it before the goal moves.
	Run_Check();
	if (!Mission_IsActive())
	{
		return;
	}
	int before = Scale_MainGoal();
	Scale_Apply(g_iPeakHumans);
	int after = Scale_MainGoal();
	if (after <= before)
	{
		return; // past the cap or a rounding step: same goal, nothing to announce
	}
	char change[32];
	Format(change, sizeof(change), "raised from %d", before);
	Scale_LogGoal(change, g_iPeakHumans);
	char number[16];
	char text[96];
	QL_Number(after, number, sizeof(number));
	Format(text, sizeof(text), "More players are playing: goal raised to %s", number);
	Hud_CenterAll(text);
}
