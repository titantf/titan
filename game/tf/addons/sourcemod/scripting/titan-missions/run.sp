// Goal contracts (entry "goal", legacy titan/mission/function.sp): law
// objectives from the pool that RED and BLU race to. When one starts
// (Run_GoalDue; the one scheduler is SideQuest_DrawTimer in
// sidequest-director.sp), the objective draw, completion
// and expiry. Both ends are reported like every team contract's (contract.sp). Staff commands: run-staff.sp.

char g_sChosenKey[MISSION_KEY_LEN]; // a staff command: the pool entry the next start takes ("" = random)
float g_flGoalEnded;                // engine time the last goal contract ended, kept across maps

void Run_Init()
{
	RegAdminCmd("sm_startmission", Command_StartMission, ADMFLAG_CONFIG, "Start a goal team contract (any argument forces the scoring mode).");
	RegAdminCmd("sm_setmission", Command_SetMission, ADMFLAG_CONFIG, "Switch the goal team contract to the pool entry <key> now, replacing a running one. Without a key it lists this map's pool in the console.");
	CreateTimer(1.0, Timer_MissionTick, _, TIMER_REPEAT);
	g_flGoalEnded = GetEngineTime();
}

/**
 * May the scheduler start a goal contract now? titan_missions_interval counts
 * from the END of the last one, so the server's 30 minutes between two paid
 * ones have always passed. AFK players do not count (#1957).
 */
bool Run_GoalDue()
{
	int afk;
	return g_hPool.Length > 0 && !QL_IsFarm() && TitanAfk_Count(afk) >= g_cvMinPlayers.IntValue
		&& GetEngineTime() - g_flGoalEnded >= g_cvInterval.FloatValue;
}

void Run_OnMapStart()
{
	TitanMode_ReadGamemode(g_sServerType, sizeof(g_sServerType));
	g_sChosenKey[0] = '\0';
	Run_Reset();
}

/** Legacy Server_ResetMissions. */
void Run_Reset()
{
	for (int i = 0; i < MISSIONS_MAX; i++)
	{
		g_Objective[i].key[0] = '\0';
		g_Objective[i].name[0] = '\0';
		g_Objective[i].code[0] = '\0';
		g_Objective[i].basePoints = 0;
		g_Objective[i].points = 0;
		g_Objective[i].score = 0;
		g_Objective[i].redPoints = 0;
		g_Objective[i].bluePoints = 0;
	}
	g_iObjectiveCount = 0;
	g_bStarting = false;
	g_bScoring = false;
	g_iPlayingTo = 0;
	Scale_Reset();
	g_iRedScore = 0;
	g_iBlueScore = 0;
	g_flStartEngine = 0.0;
	g_iStartedAt = 0;
	g_sMissionKey[0] = '\0';
	g_bContractForced = false;
	SlenderGoal_Reset();
	Hud_ClearAll();
}

/** Index of the pool entry `key` (any case), -1 when this map's pool has none. */
int Run_FindPool(const char[] key)
{
	MissionDef def;
	for (int i = 0; i < g_hPool.Length; i++)
	{
		g_hPool.GetArray(i, def);
		if (StrEqual(def.key, key, false))
		{
			return i;
		}
	}
	return -1;
}

/** Legacy Server_StartMission: announce, then draw the objectives 3 s later. */
void Run_Start(bool forced)
{
	if (Contract_IsRunning())
	{
		return;
	}
	g_bStarting = true;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && g_bMissions[client])
		{
			Hud_Center(client, "T E A M   C O N T R A C T");
			EmitSoundToClient(client, g_sMissionStartSounds[GetRandomInt(0, sizeof(g_sMissionStartSounds) - 1)]);
			EmitSoundToClient(client, g_sMissionStartSounds[GetRandomInt(0, sizeof(g_sMissionStartSounds) - 1)]);
		}
	}
	CreateTimer(3.0, Timer_MissionStart, forced, TIMER_FLAG_NO_MAPCHANGE);
}

/**
 * Compile a pool entry's rule into objective `slot`. False (and logged) when it
 * can't be read in full: such a goal contract is never drawn. A team has no life or
 * timer of its own, so streak and timer rules don't work here either.
 */
static bool Run_CompileRule(MissionDef def, int slot)
{
	JSONObject filter = def.filter[0] != '\0' ? JSONObject.FromString(def.filter) : null; // null too when cut off
	bool read = Law_CompileFilter(filter, g_ObjectiveFilter[slot]);
	LawExtra extra;
	Law_CompileExtra(filter, extra);
	delete filter;
	if (!read)
	{
		Law_ReportUnread("mission", def.key, def.name);
		return false;
	}
	if (Law_ExtraIsStateful(extra))
	{
		LogError("Goal contract \"%s\" (%s) has a streak or timer rule, which goal contracts don't support.", def.name, def.key);
		return false;
	}
	return true;
}

/**
 * Pick `count` distinct pool entries (scoring mode: only those with a score)
 * whose code can happen on this map: never the bomb on a payload map (#776),
 * also when the pool was fetched before the map's objective was known. On MvM only
 * what the rest of the mission can give (goal-fit.sp, #4444).
 */
static int Run_Draw(int count, bool scoring)
{
	ArrayList candidates = new ArrayList();
	MissionDef def;
	char why[128];
	for (int i = 0; i < g_hPool.Length; i++)
	{
		g_hPool.GetArray(i, def);
		if (scoring && def.score <= 0)
		{
			continue;
		}
		if (!Run_FitsMap(def.code))
		{
			LogMessage("Goal contract \"%s\" (%s, %s) left out: it can't be done on this map.", def.name, def.key, def.code);
			continue;
		}
		if (!GoalFit_Mission(def, scoring, why, sizeof(why)))
		{
			LogMessage("Goal contract \"%s\" (%s, %s) left out: %s.", def.name, def.key, def.code, why);
			continue;
		}
		candidates.Push(i);
	}
	int drawn = 0;
	while (drawn < count && candidates.Length > 0)
	{
		int pick = GetRandomInt(0, candidates.Length - 1);
		g_hPool.GetArray(candidates.Get(pick), def);
		candidates.Erase(pick);
		if (!Run_CompileRule(def, drawn))
		{
			continue;
		}
		Run_Fill(drawn, def);
		drawn++;
	}
	delete candidates;
	return drawn;
}

/** Objective `slot` from a pool entry whose rule is already compiled into it. */
static void Run_Fill(int slot, MissionDef def)
{
	strcopy(g_Objective[slot].key, MISSION_KEY_LEN, def.key);
	strcopy(g_Objective[slot].name, MISSION_NAME_LEN, def.name);
	strcopy(g_Objective[slot].code, 64, def.code);
	g_Objective[slot].basePoints = def.points;
	g_Objective[slot].points = def.points; // scaled by Scale_Start
	g_Objective[slot].score = def.score;
	g_Objective[slot].redPoints = 0;
	g_Objective[slot].bluePoints = 0;
}

/** The sm_setmission entry as the only objective: 1, or 0 when it left the pool or its rule can't be read (logged). */
static int Run_DrawChosen(const char[] key)
{
	int index = Run_FindPool(key);
	if (index == -1)
	{
		LogError("Goal contract \"%s\" set by sm_setmission left the pool before it started.", key);
		return 0;
	}
	MissionDef def;
	g_hPool.GetArray(index, def);
	if (!Run_CompileRule(def, 0))
	{
		return 0;
	}
	Run_Fill(0, def);
	return 1;
}

/** Legacy Timer_TeamMission_Start + T_GetMissions. */
public Action Timer_MissionStart(Handle timer, any forced)
{
	if (!g_bStarting || Mission_IsActive())
	{
		return Plugin_Stop; // staff stopped it after the announcement
	}
	g_bStarting = false;
	char chosen[MISSION_KEY_LEN];
	strcopy(chosen, sizeof(chosen), g_sChosenKey);
	g_sChosenKey[0] = '\0';
	bool scoring = false;
	int drawn = 0;
	if (chosen[0] != '\0')
	{
		drawn = Run_DrawChosen(chosen);
	}
	else
	{
		scoring = view_as<bool>(forced) || GetRandomInt(1, 10) == 1;
		drawn = Run_Draw(scoring ? GetRandomInt(2, MISSIONS_MAX) : 1, scoring);
	}
	if (drawn == 0)
	{
		LogMessage("Goal contract skipped: nothing in the pool fits this map");
		Titan_PrintPlainAll("No Team Contract fits this map right now.");
		Run_Reset();
		return Plugin_Stop;
	}
	g_iObjectiveCount = drawn;
	g_bScoring = scoring;
	Scale_Start();
	g_flStartEngine = GetEngineTime();
	g_iStartedAt = TitanAPI_Now();
	Contract_RunKey(g_iStartedAt, g_sMissionKey, sizeof(g_sMissionKey));
	char goal[CONTRACT_GOAL_TEXT_LEN];
	Run_GoalText(goal, sizeof(goal));
	Contract_SendStart(CONTRACT_GOAL, g_sMissionKey, "both", goal, g_iStartedAt, MISSION_TIME);
	LogMessage("Team contract goal started (run %s): %s", g_sMissionKey, goal);
	Hud_ShowStartPanel();
	Hud_Tick();
	return Plugin_Stop;
}

/** What the website shows: "Capture points: 20", or "First to 100: Capture points, Kill Medics". */
static void Run_GoalText(char[] out, int maxlen)
{
	if (!g_bScoring)
	{
		FormatEx(out, maxlen, "%s: %d", g_Objective[0].name, g_Objective[0].points);
		return;
	}
	FormatEx(out, maxlen, "First to %d", g_iPlayingTo);
	for (int i = 0; i < g_iObjectiveCount; i++)
	{
		Format(out, maxlen, "%s%s%s", out, i == 0 ? ": " : ", ", g_Objective[i].name);
	}
}

/** Can this law code happen here? In Slender only what the players in the round can do (#1732) on this map, on a
 *  Machine Attacks map nothing about the bomb, Tanks, Sentry Busters or a whole wave (#7009). */
bool Run_FitsMap(const char[] code)
{
	return Law_CodeFitsMap(code) && (!QL_IsSlender() || SlenderGoal_FitsMap(code))
		&& (!QL_IsMachineAttacks() || GoalFit_Story(code));
}

/** Legacy Server_CheckMissions. */
void Run_Check()
{
	if (g_bScoring)
	{
		if (g_iBlueScore >= g_iPlayingTo)
		{
			Run_Complete(view_as<int>(TFTeam_Blue));
		}
		else if (g_iRedScore >= g_iPlayingTo)
		{
			Run_Complete(view_as<int>(TFTeam_Red));
		}
		return;
	}
	int blue = 0;
	int red = 0;
	for (int i = 0; i < g_iObjectiveCount; i++)
	{
		if (g_Objective[i].bluePoints >= g_Objective[i].points)
		{
			blue++;
		}
		if (g_Objective[i].redPoints >= g_Objective[i].points)
		{
			red++;
		}
	}
	if (blue == g_iObjectiveCount)
	{
		Run_Complete(view_as<int>(TFTeam_Blue));
	}
	else if (red == g_iObjectiveCount)
	{
		Run_Complete(view_as<int>(TFTeam_Red));
	}
}

/** On the winning team. In Slender: in the round, or caught after helping (#1732). */
static bool Run_Wins(int client, int team)
{
	return QL_IsSlender() ? g_bHelped[client] || SlenderGoal_Counts(client) : GetClientTeam(client) == team;
}

/**
 * Legacy Server_CompleteMission: the winners are the humans of `team`. The
 * server validates the run (pool objectives, duration, players, 30 min
 * spacing, goals against its own peak of players) and pays them; the notices
 * announce the rewards.
 */
void Run_Complete(int team)
{
	char teamName[8];
	if (!Mission_TeamName(team, teamName, sizeof(teamName)))
	{
		return;
	}
	int winners[MAXPLAYERS + 1];
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client))
		{
			continue;
		}
		if (Run_Wins(client, team))
		{
			Hud_Center(client, "C O N T R A C T   C O M P L E T E");
			if (g_bMissions[client])
			{
				EmitSoundToClient(client, MISSION_SOUND_WIN);
				EmitSoundToClient(client, MISSION_SOUND_WIN);
			}
			winners[count++] = client;
		}
		else if (GetClientTeam(client) > 1 && !QL_IsSlender())
		{
			Hud_Center(client, "C O N T R A C T   L O S T");
		}
	}
	if (count == 0)
	{
		Run_Fail("nobody was left on the winning team", true);
		return;
	}
	JSONObject result = new JSONObject();
	JSONArray objectives = new JSONArray();
	JSONArray goals = new JSONArray();
	for (int i = 0; i < g_iObjectiveCount; i++)
	{
		objectives.PushString(g_Objective[i].key);
		if (!g_bScoring)
		{
			goals.PushInt(g_Objective[i].points);
		}
	}
	if (g_bScoring)
	{
		goals.PushInt(g_iPlayingTo);
	}
	result.Set("goals", goals);
	result.SetString("mode", g_bScoring ? "scoring" : "single");
	result.Set("objectives", objectives);
	result.SetInt("peakHumans", g_iGoalHumans);
	result.SetInt("afkHumans", g_iPeakAfk); // #1957: the server takes them off the players it saw
	Contract_SendEnd(CONTRACT_GOAL, g_sMissionKey, teamName, true, g_iStartedAt, winners, count, result);
	if (g_bContractForced)
	{
		LogMessage("Team contract goal won by %s as a staff test, paying nothing (run %s)", teamName, g_sMissionKey);
		Titan_PrintPlainAll("TEAM CONTRACT complete. This was a staff test, so it gives no reward.");
	}
	else
	{
		LogMessage("Team contract goal won by %s, paying %d XP each to %d players (run %s)", teamName, TitanTeamContract_Xp(CONTRACT_GOAL), count, g_sMissionKey);
	}
	delete objectives;
	delete goals;
	delete result;
	Run_Ended();
}

/** A goal contract ends unpaid, or one that was only announced is called off. `silent` skips the chat (map end). */
void Run_Fail(const char[] why, bool silent)
{
	g_sChosenKey[0] = '\0';
	if (!Mission_IsActive())
	{
		Run_Reset();
		return;
	}
	int nobody[1];
	Contract_SendEnd(CONTRACT_GOAL, g_sMissionKey, "both", false, g_iStartedAt, nobody, 0);
	LogMessage("Team contract goal failed (run %s): %s", g_sMissionKey, why);
	if (!silent)
	{
		Titan_PrintPlainAll("TEAM CONTRACT failed: %s. No reward this time.", why);
	}
	Run_Ended();
}

/** After either end: the next goal contract and the next draw wait their time. */
static void Run_Ended()
{
	Run_Reset();
	g_flGoalEnded = GetEngineTime();
	SideQuest_DelayDraw();
}

/** 1 s tick: expiry (legacy Timer_TeamMission_Expire), goal raises and the side panels. */
public Action Timer_MissionTick(Handle timer)
{
	if (!Mission_IsActive())
	{
		return Plugin_Continue;
	}
	if (GetEngineTime() - g_flStartEngine >= float(MISSION_TIME))
	{
		Hud_CenterAll("C O N T R A C T   E X P I R E D");
		Run_Fail("time ran out", false);
		return Plugin_Continue;
	}
	int afk;
	if (TitanAfk_Count(afk) == 0 && afk > 0)
	{
		Titan_PrintPlainAll("TEAM CONTRACT called off: every player is AFK. It counts as a loss for nobody.");
		Run_Fail("called off, every player is AFK", true); // #1957
		return Plugin_Continue;
	}
	Scale_Tick();
	if (!Mission_IsActive())
	{
		return Plugin_Continue; // completed by the check before a raise
	}
	Hud_Tick();
	return Plugin_Continue;
}
