// titan-autoplay: the measuring run of #1417. On an empty server
// `sm_autoplay_trial <bots> <seconds>` adds TFBots and compares two stretches:
// the bots as they are, then the same bots driven by autoplay the way an AFK
// player would be. The log gets the time per tick of both, what autoplay itself
// costs, and whether the driven bots got anywhere.

#define TRIAL_MAX_DEFENDERS 10
/** Seconds of a started wave before the stretches begin: the robots walk in. */
#define TRIAL_WAVE_WALK 15.0

enum TrialPhase
{
	Trial_Off = 0,
	Trial_Join,
	Trial_Wave,
	Trial_Stock,
	Trial_Driven
};

static TrialPhase s_Phase;
static int s_iBots;
static float s_flSeconds;
static float s_flUntil;       // engine time
static int s_iTicks;
static float s_flStart;
static float s_flLastFrame;
static float s_flWorstGap;
static int s_iLateFrames;
static float s_flOwnMs;       // autoplay's own time this phase
static float s_flOwnWorst;    // most in one tick
static float s_flOwnTick;
static int s_iKills;
static int s_iDeaths;
static int s_iFalls;
static int s_iCaps;
static float s_flWalked;
static float s_vLast[MAXPLAYERS + 1][3];
static int s_iMinPlayers = -1; // tf_mvm_min_players_to_start before the trial

void Trial_Init()
{
	RegServerCmd("sm_autoplay_trial", Command_Trial, "Server console only: measure autoplay with bots on an empty server (#1417).");
	HookEvent("player_death", Event_TrialDeath);
	HookEventEx("teamplay_point_captured", Event_TrialCapture);
	HookEventEx("teamplay_flag_event", Event_TrialCapture);
}

void Trial_OnMapStart()
{
	Trial_Restore();
}

/** No trial runs; TF2's own rule for starting a wave is back. */
void Trial_Restore()
{
	s_Phase = Trial_Off;
	ConVar least = FindConVar("tf_mvm_min_players_to_start");
	if (s_iMinPlayers >= 0 && least != null)
	{
		least.IntValue = s_iMinPlayers;
	}
	s_iMinPlayers = -1;
}

/** Is this bot driven for the measuring run? */
bool Trial_Drives(int client)
{
	return s_Phase == Trial_Driven && Trial_IsBot(client);
}

static bool Trial_IsBot(int client)
{
	return IsClientInGame(client) && IsFakeClient(client) && !IsClientSourceTV(client) && !IsClientReplay(client)
		&& GetClientTeam(client) > view_as<int>(TFTeam_Spectator)
		&& !(Goal_IsMvM() && GetClientTeam(client) == view_as<int>(TFTeam_Blue));
}

static int Trial_Humans()
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientConnected(i) && !IsFakeClient(i))
		{
			count++;
		}
	}
	return count;
}

public Action Command_Trial(int args)
{
	if (Trial_Humans() > 0)
	{
		PrintToServer("[titan-autoplay] trial refused: players are on this server.");
		return Plugin_Handled;
	}
	if (s_Phase != Trial_Off)
	{
		PrintToServer("[titan-autoplay] a trial is running.");
		return Plugin_Handled;
	}
	if (Nav_Areas() <= 0)
	{
		PrintToServer("[titan-autoplay] trial refused: no nav mesh on this map.");
		return Plugin_Handled;
	}
	s_iBots = args >= 1 ? GetCmdArgInt(1) : 6;
	s_flSeconds = args >= 2 ? GetCmdArgFloat(2) : 25.0;
	if (s_iBots < 1 || s_iBots > 24 || s_flSeconds < 5.0 || s_flSeconds > 120.0)
	{
		PrintToServer("[titan-autoplay] usage: sm_autoplay_trial <bots 1-24> <seconds 5-120>");
		return Plugin_Handled;
	}
	bool mvm = Goal_IsMvM();
	if (mvm)
	{
		// 22 of the 32 slots belong to the robots
		s_iBots = s_iBots > TRIAL_MAX_DEFENDERS ? TRIAL_MAX_DEFENDERS : s_iBots;
		ServerCommand("tf_bot_add %d red noquota", s_iBots);
	}
	else
	{
		ServerCommand("tf_bot_add %d red noquota; tf_bot_add %d blue noquota", (s_iBots + 1) / 2, s_iBots / 2);
	}
	s_Phase = Trial_Join;
	s_flUntil = GetEngineTime() + 12.0;
	char map[64];
	GetCurrentMap(map, sizeof(map));
	char check[192];
	Nav_Check(check, sizeof(check));
	LogMessage("trial mesh: %s", check);
	LogMessage("trial start map=%s bots=%d seconds=%.0f nav areas=%d mvm=%d", map, s_iBots, s_flSeconds, Nav_Areas(), mvm);
	return Plugin_Handled;
}

/** Autoplay's own time for one player in one tick. */
void Trial_Cost(float ms)
{
	s_flOwnMs += ms;
	s_flOwnTick += ms;
}

void Trial_Frame()
{
	if (s_Phase == Trial_Off)
	{
		return;
	}
	float now = GetEngineTime();
	if (Trial_Humans() > 0)
	{
		Trial_End("a player joined");
		return;
	}
	float gap = now - s_flLastFrame;
	s_flLastFrame = now;
	s_iTicks++;
	if (s_iTicks > 1)
	{
		s_flWorstGap = gap > s_flWorstGap ? gap : s_flWorstGap;
		s_iLateFrames += gap > GetTickInterval() * 1.5 ? 1 : 0;
	}
	s_flOwnWorst = s_flOwnTick > s_flOwnWorst ? s_flOwnTick : s_flOwnWorst;
	s_flOwnTick = 0.0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Trial_IsBot(i) && IsPlayerAlive(i))
		{
			float at[3];
			GetClientAbsOrigin(i, at);
			float step = GetVectorDistance(at, s_vLast[i]);
			s_flWalked += step < 60.0 ? step : 0.0;
			s_vLast[i] = at;
		}
	}
	if (now < s_flUntil)
	{
		return;
	}
	switch (s_Phase)
	{
		case Trial_Join:
		{
			Trial_Classes();
			if (!Goal_IsMvM())
			{
				Trial_Begin(Trial_Stock);
				return;
			}
			// TF2 counts humans only before it lets a wave start.
			ConVar least = FindConVar("tf_mvm_min_players_to_start");
			if (least != null && s_iMinPlayers < 0)
			{
				s_iMinPlayers = least.IntValue;
				least.IntValue = 0;
			}
			GameRules_SetPropFloat("m_flRestartRoundTime", GetGameTime() + 1.0);
			s_Phase = Trial_Wave;
			s_flUntil = now + TRIAL_WAVE_WALK;
		}
		case Trial_Wave:
		{
			int res = FindEntityByClassname(-1, "tf_objective_resource");
			LogMessage("trial wave %s, %d robots", res != -1 && GetEntProp(res, Prop_Send, "m_bMannVsMachineBetweenWaves") == 0 ? "runs" : "did not start", Trial_Robots());
			Trial_Begin(Trial_Stock);
		}
		case Trial_Stock:
		{
			Trial_Report("stock");
			for (int i = 1; i <= MaxClients; i++)
			{
				if (IsClientInGame(i))
				{
					Drive_Reset(i);
				}
			}
			Trial_Begin(Trial_Driven);
		}
		case Trial_Driven:
		{
			Trial_Report("driven");
			Trial_End("done");
		}
	}
}

/** Bots TF2 left without a class get one, so everybody of the trial plays. */
static void Trial_Classes()
{
	int given;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Trial_IsBot(i) && TF2_GetPlayerClass(i) == TFClass_Unknown)
		{
			TFClassType class = view_as<TFClassType>(1 + given % 9);
			SetEntProp(i, Prop_Send, "m_iDesiredPlayerClass", view_as<int>(class));
			TF2_SetPlayerClass(i, class);
			TF2_RespawnPlayer(i);
			given++;
		}
	}
	LogMessage("trial gave %d bots a class", given);
}

static int Trial_Robots()
{
	int count;
	for (int i = 1; i <= MaxClients; i++)
	{
		count += IsClientInGame(i) && Goal_IsMvM() && GetClientTeam(i) == view_as<int>(TFTeam_Blue) && IsPlayerAlive(i) ? 1 : 0;
	}
	return count;
}

static void Trial_Begin(TrialPhase phase)
{
	s_Phase = phase;
	s_flStart = GetEngineTime();
	s_flLastFrame = s_flStart;
	s_flUntil = s_flStart + s_flSeconds;
	s_iTicks = 0;
	s_flWorstGap = 0.0;
	s_iLateFrames = 0;
	s_flOwnMs = 0.0;
	s_flOwnWorst = 0.0;
	s_flOwnTick = 0.0;
	s_iKills = 0;
	s_iDeaths = 0;
	s_iCaps = 0;
	s_flWalked = 0.0;
	g_iNavAsks = 0;
	g_iNavFails = 0;
	g_flNavMs = 0.0;
	g_flNavMaxMs = 0.0;
	g_iStuckCount = 0;
	g_iLostCount = 0;
	g_iNavAround = 0;
	g_iNavDrops = 0;
	s_iFalls = 0;
	LogMessage("trial phase %d begins", view_as<int>(phase));
}

static void Trial_Report(const char[] name)
{
	int playing, alive;
	for (int i = 1; i <= MaxClients; i++)
	{
		playing += Trial_IsBot(i) ? 1 : 0;
		alive += Trial_IsBot(i) && IsPlayerAlive(i) ? 1 : 0;
	}
	float ticks = float(s_iTicks > 0 ? s_iTicks : 1);
	LogMessage("trial %s: bots=%d alive=%d robots=%d ticks=%d tickrate=%.1f late=%d worst gap=%.1fms | autoplay %.3fms/tick, worst tick %.2fms | routes %d (failed %d) avg %.2fms max %.2fms | walked %.0f per bot, kills %d deaths %d caps %d stuck %d | lost the way %d, falls %d, routes around a deep drop %d, down one %d",
		name, playing, alive, Trial_Robots(), s_iTicks, ticks / (GetEngineTime() - s_flStart), s_iLateFrames, s_flWorstGap * 1000.0,
		s_flOwnMs / ticks, s_flOwnWorst, g_iNavAsks, g_iNavFails, g_iNavAsks > 0 ? g_flNavMs / float(g_iNavAsks) : 0.0, g_flNavMaxMs,
		s_flWalked / float(playing > 0 ? playing : 1), s_iKills, s_iDeaths, s_iCaps, g_iStuckCount,
		g_iLostCount, s_iFalls, g_iNavAround, g_iNavDrops);
	if (StrEqual(name, "driven"))
	{
		for (int i = 1; i <= MaxClients; i++)
		{
			if (Trial_IsBot(i))
			{
				char goal[16];
				Goal_Name(g_Goal[i].kind, goal, sizeof(goal));
				LogMessage("trial bot %d class=%d alive=%d goal=%s far=%.0f route=%d/%d", i, view_as<int>(TF2_GetPlayerClass(i)),
					IsPlayerAlive(i), goal, GetVectorDistance(s_vLast[i], g_Goal[i].pos), g_Route[i].at, g_Route[i].len);
			}
		}
	}
}

static void Trial_End(const char[] why)
{
	Trial_Restore();
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Trial_IsBot(i))
		{
			KickClient(i, "trial over");
		}
	}
	LogMessage("trial end: %s", why);
}

public void Event_TrialDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (s_Phase == Trial_Off)
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid")), attacker = GetClientOfUserId(event.GetInt("attacker"));
	s_iDeaths += victim > 0 && Trial_IsBot(victim) ? 1 : 0;
	s_iFalls += victim > 0 && Trial_IsBot(victim) && (event.GetInt("damagebits") & DMG_FALL) != 0 ? 1 : 0;
	s_iKills += attacker > 0 && attacker != victim && Trial_IsBot(attacker) ? 1 : 0;
}

public void Event_TrialCapture(Event event, const char[] name, bool dontBroadcast)
{
	s_iCaps++;
}
