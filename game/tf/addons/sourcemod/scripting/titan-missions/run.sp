// Mission lifecycle (legacy titan/mission/function.sp): the periodic draw,
// sm_startmission, the objective draw from the pool, completion checks,
// completion (missions.complete) and expiry.

Handle g_hDrawTimer;

void Run_Init()
{
	RegAdminCmd("sm_startmission", Command_StartMission, ADMFLAG_ROOT, "Start a team mission (any argument forces the scoring mode).");
	CreateTimer(1.0, Timer_MissionTick, _, TIMER_REPEAT);
	g_cvInterval.AddChangeHook(Run_OnIntervalChanged);
	Run_ScheduleDraws();
}

static void Run_ScheduleDraws()
{
	delete g_hDrawTimer;
	g_hDrawTimer = CreateTimer(g_cvInterval.FloatValue, Timer_MissionDraw, _, TIMER_REPEAT);
}

public void Run_OnIntervalChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	Run_ScheduleDraws();
}

void Run_OnMapStart()
{
	QL_GetServerType(g_sServerType, sizeof(g_sServerType));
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
	Hud_ClearAll();
}

/** Legacy Timer_TeamMission: every 40 min, 40 % chance with at least 6 humans. */
public Action Timer_MissionDraw(Handle timer)
{
	if (!QL_IsFarm() && QL_CountHumans() >= g_cvMinPlayers.IntValue && GetRandomInt(1, 100) <= g_cvChance.IntValue)
	{
		Run_Start(false);
	}
	return Plugin_Continue;
}

public Action Command_StartMission(int client, int args)
{
	if (Mission_IsActive() || g_bStarting)
	{
		ReplyToCommand(client, "[Titan] A team mission is already running.");
		return Plugin_Handled;
	}
	Run_Start(args >= 1);
	return Plugin_Handled;
}

/** Legacy Server_StartMission: announce, then draw the objectives 3 s later. */
void Run_Start(bool forced)
{
	if (Mission_IsActive() || g_bStarting)
	{
		return;
	}
	g_bStarting = true;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && g_bMissions[client])
		{
			Hud_Center(client, "M I S S I O N   T I M E");
			EmitSoundToClient(client, g_sMissionStartSounds[GetRandomInt(0, sizeof(g_sMissionStartSounds) - 1)]);
			EmitSoundToClient(client, g_sMissionStartSounds[GetRandomInt(0, sizeof(g_sMissionStartSounds) - 1)]);
		}
	}
	CreateTimer(3.0, Timer_MissionStart, forced, TIMER_FLAG_NO_MAPCHANGE);
}

/** Pick `count` distinct pool entries (scoring mode: only those with a score). */
static int Run_Draw(int count, bool scoring)
{
	ArrayList candidates = new ArrayList();
	MissionDef def;
	for (int i = 0; i < g_hPool.Length; i++)
	{
		g_hPool.GetArray(i, def);
		if (!scoring || def.score > 0)
		{
			candidates.Push(i);
		}
	}
	int drawn = 0;
	while (drawn < count && candidates.Length > 0)
	{
		int pick = GetRandomInt(0, candidates.Length - 1);
		g_hPool.GetArray(candidates.Get(pick), def);
		candidates.Erase(pick);
		JSONObject filter = null;
		if (def.filter[0] != '\0')
		{
			filter = JSONObject.FromString(def.filter);
			if (filter == null)
			{
				continue; // truncated or invalid filter: never progress a wrong objective
			}
		}
		Law_CompileFilter(filter, g_ObjectiveFilter[drawn]);
		Law_CompileExtra(filter, g_ObjectiveExtra[drawn]);
		delete filter;
		strcopy(g_Objective[drawn].key, MISSION_KEY_LEN, def.key);
		strcopy(g_Objective[drawn].name, MISSION_NAME_LEN, def.name);
		strcopy(g_Objective[drawn].code, 64, def.code);
		g_Objective[drawn].basePoints = def.points;
		g_Objective[drawn].points = def.points; // scaled by Scale_Start
		g_Objective[drawn].score = def.score;
		g_Objective[drawn].redPoints = 0;
		g_Objective[drawn].bluePoints = 0;
		drawn++;
	}
	delete candidates;
	return drawn;
}

/** Legacy Timer_TeamMission_Start + T_GetMissions. */
public Action Timer_MissionStart(Handle timer, any forced)
{
	g_bStarting = false;
	if (Mission_IsActive())
	{
		return Plugin_Stop;
	}
	bool scoring = view_as<bool>(forced) || GetRandomInt(1, 10) == 1;
	int count = scoring ? GetRandomInt(2, MISSIONS_MAX) : 1;
	int drawn = Run_Draw(count, scoring);
	if (drawn == 0)
	{
		Titan_PrintToChatAll("Couldn't find any missions.");
		Run_Reset();
		return Plugin_Stop;
	}
	g_iObjectiveCount = drawn;
	g_bScoring = scoring;
	Scale_Start();
	g_flStartEngine = GetEngineTime();
	g_iStartedAt = TitanAPI_Now();
	Format(g_sMissionKey, sizeof(g_sMissionKey), "m-%d-%d", g_iStartedAt, GetRandomInt(1000, 9999));
	Hud_ShowStartPanel();
	Hud_Tick();
	return Plugin_Stop;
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
	JSONObject payload = new JSONObject();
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
	JSONArray winners = new JSONArray();
	char steamId[24];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client))
		{
			continue;
		}
		if (GetClientTeam(client) == team)
		{
			Hud_Center(client, "C O N T R A C T   C O M P L E T E");
			if (g_bMissions[client])
			{
				EmitSoundToClient(client, MISSION_SOUND_WIN);
				EmitSoundToClient(client, MISSION_SOUND_WIN);
			}
			Law_Progress(client, 0, LAW_WIN_TEAMMISSION);
			if (winners.Length < 64 && TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
			{
				winners.PushString(steamId);
			}
		}
		else if (GetClientTeam(client) > 1)
		{
			Hud_Center(client, "M I S S I O N   F A I L E D");
		}
	}
	payload.Set("goals", goals);
	payload.SetString("missionKey", g_sMissionKey);
	payload.SetString("mode", g_bScoring ? "scoring" : "single");
	payload.Set("objectives", objectives);
	payload.SetInt("peakHumans", g_iGoalHumans);
	payload.SetInt("startedAt", g_iStartedAt);
	payload.SetString("team", teamName);
	payload.Set("winners", winners);
	if (winners.Length > 0)
	{
		TitanAPI_Emit(0, TITAN_EV_MISSIONS_COMPLETE, payload, TITAN_EV_MISSIONS_COMPLETE_FLAGS);
	}
	delete objectives;
	delete goals;
	delete winners;
	delete payload;
	Run_Reset();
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
		Run_Reset();
		Hud_CenterAll("M I S S I O N   E X P I R E D");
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
