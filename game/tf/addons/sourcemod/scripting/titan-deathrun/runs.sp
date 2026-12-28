// titan-deathrun: the runs of a round (#4164). The clock of everybody starts when the runners are let go
// (arena_round_start) and stops when the runner touches the finish. A runner has one run per round, and it ends
// without a time when they die, are respawned, change team, go AFK, fly, use a teleporter, or staff change the
// round with a command. The teleports of the map itself are part of the course.
//
// A round is a normal one while a player who is there is Death. With a bot as Death, a Death who left or is AFK,
// or after !freerun, the runs that are not finished yet are free runs, with records of their own.
//
// Log lines: "round: ..." when a round starts and when it turns into a free run, "run: ..." for each finish.

#define DR_IDLE 60            // seconds without a key or a look around until Death is not there

DrRun g_DrRun[MAXPLAYERS + 1];
bool g_bDrRound;              // the runners are let go and the round is not over
bool g_bDrFree;               // the round is a free run
static bool s_bRunsFreerun;   // !freerun
static bool s_bRunsDied;      // a player who was Death got killed
static int s_iRunsTick;       // when the runners were let go
static float s_vRunsStart[MAXPLAYERS + 1][3];
static float s_vRunsLast[MAXPLAYERS + 1][3];
static float s_vRunsSpeed[MAXPLAYERS + 1][3];
static float s_vRunsLook[MAXPLAYERS + 1][3];
static int s_iRunsKeys[MAXPLAYERS + 1];
static int s_iRunsIdle[MAXPLAYERS + 1]; // seconds

void Runs_Init()
{
	HookEvent("arena_round_start", Runs_OnRoundStart, EventHookMode_PostNoCopy);
	HookEvent("arena_win_panel", Runs_OnRoundOver, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_win", Runs_OnRoundOver, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_stalemate", Runs_OnRoundOver, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_start", Runs_OnRoundReset, EventHookMode_PostNoCopy);
	HookEvent("player_death", Runs_OnDeath);
	HookEvent("player_spawn", Runs_OnSpawn);
	HookEvent("player_team", Runs_OnTeam);
	HookEvent("player_teleported", Runs_OnTeleported);
	CreateTimer(1.0, Runs_OnSecond, _, TIMER_REPEAT);
}

/** Everything of the last round. */
void Runs_Clear()
{
	DrRun empty;
	g_bDrRound = false;
	g_bDrFree = false;
	s_bRunsFreerun = false;
	s_bRunsDied = false;
	for (int client = 0; client <= MaxClients; client++)
	{
		g_DrRun[client] = empty;
		s_iRunsIdle[client] = 0;
	}
	Clock_Clear();
}

/** The clock of the round. */
int Runs_Ms()
{
	return Times_TicksToMs(GetGameTickCount() - s_iRunsTick, GetTickInterval());
}

/** AFK, or a bot plays for them. */
static bool Runs_IsAway(int client)
{
	return TitanAfk_IsAway(client) || TitanAutoplay_Is(client);
}

public void Runs_OnRoundReset(Event event, const char[] name, bool dontBroadcast)
{
	Runs_Clear();
}

public void Runs_OnRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	Dr_ReadMode();
	Runs_Clear();
	if (!g_bDrMode)
	{
		return;
	}
	Dr_ReadGroup();
	g_bDrRound = true;
	s_iRunsTick = GetGameTickCount();
	int runners, outside;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Dr_IsHuman(client) || GetClientTeam(client) != view_as<int>(TFTeam_Red) || !IsPlayerAlive(client))
		{
			continue;
		}
		GetClientAbsOrigin(client, s_vRunsStart[client]);
		s_vRunsLast[client] = s_vRunsStart[client];
		if (Dr_Start(g_DrRun[client], true, Runs_IsAway(client), g_bDrAreas, Dr_BoxHolds(g_iDrStart, s_vRunsStart[client])))
		{
			runners++;
		}
		else
		{
			outside++;
		}
	}
	Runs_ReadDeath();
	char kind[24];
	Dr_KindText(g_iDrGroup, g_bDrFree, kind, sizeof(kind));
	LogMessage("round: %d runners start on %s (%s)%s, %d without a run", runners, g_sDrMap, kind[0] == '\0' ? "normal weapons" : kind,
		g_bDrAreas ? "" : ", no start and finish yet", outside);
	Cheats_Check();
	Areas_Load(); // the records of other servers
}

/** The areas came, or staff changed them, while a round goes on: who did not start in the start has no run. */
void Runs_OnAreas()
{
	if (!g_bDrRound || !g_bDrAreas)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_DrRun[client].state == DR_RUNNING && !Dr_BoxHolds(g_iDrStart, s_vRunsStart[client]))
		{
			DrRun empty;
			g_DrRun[client] = empty;
		}
	}
}

public void Runs_OnRoundOver(Event event, const char[] name, bool dontBroadcast)
{
	Runs_EndAll(DR_END_ROUND);
	g_bDrRound = false;
}

// --- what ends a run ---------------------------------------------------------

void Runs_End(int client, int reason)
{
	if (!Dr_End(g_DrRun[client], reason) || !Dr_EndTold(reason) || !Dr_IsHuman(client))
	{
		return;
	}
	char why[48];
	Dr_EndText(reason, why, sizeof(why));
	Titan_PrintToChat(client, "Your run has no time: %s.", why);
}

void Runs_EndAll(int reason)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Runs_End(client, reason);
	}
}

bool Runs_Any()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_DrRun[client].state == DR_RUNNING)
		{
			return true;
		}
	}
	return false;
}

public void Runs_OnDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client < 1 || (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER) != 0)
	{
		return; // a Spy who only looks dead
	}
	Runs_End(client, DR_END_DEATH);
	if (g_bDrRound && Dr_IsHuman(client) && GetClientTeam(client) == view_as<int>(TFTeam_Blue))
	{
		s_bRunsDied = s_bRunsDied || !g_bDrFree;
	}
}

public void Runs_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && g_bDrRound)
	{
		Runs_End(client, DR_END_RESPAWN);
	}
}

public void Runs_OnTeam(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0)
	{
		Runs_End(client, DR_END_TEAM);
	}
}

/** A teleporter that an Engineer built. */
public void Runs_OnTeleported(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0)
	{
		Runs_End(client, DR_END_TELEPORT);
	}
}

void Runs_OnDisconnect(int client)
{
	DrRun empty;
	g_DrRun[client] = empty;
	s_iRunsIdle[client] = 0;
}

public void TitanAfk_OnChanged(int client, bool afk)
{
	if (afk)
	{
		Runs_End(client, DR_END_AFK);
	}
}

// --- Death -------------------------------------------------------------------

/** From freerun: Death gave the runners a round without traps. */
public void Freerun_OnStart()
{
	s_bRunsFreerun = true;
	Runs_ReadDeath();
}

/** Each second: who is there, and whether the round still has a Death. */
public Action Runs_OnSecond(Handle timer)
{
	if (!g_bDrRound)
	{
		return Plugin_Continue;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Dr_IsHuman(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		if (g_DrRun[client].state == DR_RUNNING && Runs_IsAway(client))
		{
			Runs_End(client, DR_END_AFK);
		}
		if (GetClientTeam(client) != view_as<int>(TFTeam_Blue))
		{
			continue;
		}
		float look[3];
		GetClientEyeAngles(client, look);
		int keys = GetClientButtons(client);
		bool still = keys == s_iRunsKeys[client] && GetVectorDistance(look, s_vRunsLook[client]) < 0.1;
		s_iRunsIdle[client] = still ? s_iRunsIdle[client] + 1 : 0;
		s_iRunsKeys[client] = keys;
		s_vRunsLook[client] = look;
	}
	Runs_ReadDeath();
	return Plugin_Continue;
}

/** A round that turned into a free run stays one. */
static void Runs_ReadDeath()
{
	if (!g_bDrRound || g_bDrFree)
	{
		return;
	}
	int active, away;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Dr_IsHuman(client) || !IsPlayerAlive(client) || GetClientTeam(client) != view_as<int>(TFTeam_Blue))
		{
			continue;
		}
		if (Runs_IsAway(client) || s_iRunsIdle[client] >= DR_IDLE)
		{
			away++;
		}
		else
		{
			active++;
		}
	}
	if (!Dr_IsFree(s_bRunsFreerun, active, away, s_bRunsDied))
	{
		return;
	}
	g_bDrFree = true;
	int ms = Runs_Ms();
	LogMessage("round: a free run after %d s (%s)", ms / 1000, s_bRunsFreerun ? "!freerun" : away > 0 ? "Death is AFK" : "no player is Death");
	if (ms >= DR_MIN_MS && Runs_Any())
	{
		Titan_PrintToChatAll("This is a free run now: its times have a list of their own.");
	}
}

// --- the finish --------------------------------------------------------------

/** Each frame, for who runs. */
void Runs_OnGameFrame()
{
	if (!g_bDrRound)
	{
		return;
	}
	float now[3];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_DrRun[client].state != DR_RUNNING || !IsClientInGame(client))
		{
			continue;
		}
		if (GetEntityMoveType(client) == MOVETYPE_NOCLIP)
		{
			Runs_End(client, DR_END_NOCLIP);
			continue;
		}
		GetClientAbsOrigin(client, now);
		if (g_bDrAreas && Dr_Reached(g_iDrFinish, s_vRunsLast[client], s_vRunsSpeed[client], now, GetTickInterval()))
		{
			Runs_Finish(client);
		}
		s_vRunsLast[client] = now;
		GetEntPropVector(client, Prop_Data, "m_vecAbsVelocity", s_vRunsSpeed[client]);
	}
}

static void Runs_Finish(int client)
{
	if (Dr_ServerGroup() != g_iDrGroup)
	{
		Runs_EndAll(DR_END_WEAPONS);
		return;
	}
	Runs_ReadDeath();
	int ms = Runs_Ms();
	int free = g_bDrFree ? 1 : 0;
	if (Dr_Finish(g_DrRun[client], ms, Records_Best(client, free), g_bDrFree))
	{
		Clock_OnFinish(client);
		Records_Send(client, ms, g_bDrFree);
	}
}
