// titan-mvm: stall watch (#411). A broken MvM or Machine Attacks server used
// to sit idle until a player complained: robots that stop spawning in the
// middle of a wave, or a mission whose wave stays at 0 (no popfile, no
// objective resource). Every 15 s, with a human on the server:
// - no robot spawn: an active wave (mvm_begin_wave until it is won, lost or
//   the mission ends) with no robot spawned and none alive (no tank either)
//   for STALL_SECONDS;
// - wave at 0: the wave counter at 0 for STALL_SECONDS while somebody is
//   ready to play. The game reads the mission at the first round, which waits
//   for a player with a class: until then 0 is right, however long the only
//   player on the server looks at the class menu.
// Each incident is reported once: a line in the server log and
// a staff alert `mvmStalled` with the map and mission (titan/staff-alert.inc,
// #3159), which opens the server's alert on the staff game API page and is
// posted in the staff Discord channel. A robot spawn, a new wave or a map
// change ends it.

#include "stall-pure.sp"

#define STALL_SECONDS 180.0
#define STALL_CHECK 15.0
#define STALL_NO_SPAWN 0
#define STALL_WAVE_ZERO 1

static bool g_bStallWave;
/** Last time robots were seen (spawn, alive or tank) in the active wave. */
static float g_fStallSeen = -1.0;
/** Since when the wave counter is 0 with a player ready to play. */
static float g_fStallZeroSince = -1.0;
static bool g_bStallReported[2];

void Stall_Init()
{
	HookEvent("mvm_begin_wave", Stall_OnWaveStart, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Stall_OnWaveEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", Stall_OnWaveEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_mission_complete", Stall_OnWaveEnd, EventHookMode_PostNoCopy);
	HookEvent("player_spawn", Stall_OnSpawn);
}

void Stall_OnMapStart()
{
	Stall_Reset();
	CreateTimer(STALL_CHECK, Timer_Stall, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

static void Stall_Reset()
{
	g_bStallWave = false;
	g_fStallSeen = -1.0;
	g_fStallZeroSince = -1.0;
	g_bStallReported[STALL_NO_SPAWN] = false;
	g_bStallReported[STALL_WAVE_ZERO] = false;
}

/** The wave runs and its robots stopped coming: a server fault, not a stuck team (guide.sp). */
bool Stall_NoRobots()
{
	return g_bStallReported[STALL_NO_SPAWN];
}

public void Stall_OnWaveStart(Event event, const char[] name, bool dontBroadcast)
{
	g_bStallWave = true;
	g_fStallSeen = GetGameTime();
	g_bStallReported[STALL_NO_SPAWN] = false;
}

public void Stall_OnWaveEnd(Event event, const char[] name, bool dontBroadcast)
{
	g_bStallWave = false;
	g_fStallSeen = -1.0;
	g_bStallReported[STALL_NO_SPAWN] = false;
}

public void Stall_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bStallWave)
	{
		return;
	}
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && IsClientInGame(client) && IsFakeClient(client) && GetClientTeam(client) == Mvm_RobotTeam())
	{
		Stall_Seen(GetGameTime());
	}
}

/** Robots are coming: the no-spawn incident (if any) is over. */
static void Stall_Seen(float now)
{
	g_fStallSeen = now;
	if (g_bStallReported[STALL_NO_SPAWN])
	{
		g_bStallReported[STALL_NO_SPAWN] = false;
		LogMessage("titan-mvm: MvM robots spawn again");
	}
}

public Action Timer_Stall(Handle timer)
{
	Stall_Check(GetGameTime());
	return Plugin_Continue;
}

static void Stall_Check(float now)
{
	if (!Mvm_Playing())
	{
		Stall_Reset();
		return;
	}
	int humans = Stall_Humans();
	if (humans == 0)
	{
		// Nobody is waiting: the clocks start again when someone joins.
		g_fStallZeroSince = -1.0;
		if (g_bStallWave)
		{
			g_fStallSeen = now;
		}
		return;
	}
	int wave = Mvm_CurrentWave();
	g_fStallZeroSince = Stall_ZeroSince(g_fStallZeroSince, now, wave, Stall_Ready());
	if (wave != 0)
	{
		g_bStallReported[STALL_WAVE_ZERO] = false;
	}
	else if (g_fStallZeroSince >= 0.0 && now - g_fStallZeroSince >= STALL_SECONDS)
	{
		Stall_Report(STALL_WAVE_ZERO, humans, now - g_fStallZeroSince);
	}
	if (!g_bStallWave || GameRules_GetRoundState() != RoundState_RoundRunning)
	{
		return;
	}
	if (g_fStallSeen < 0.0 || Stall_RobotsAlive())
	{
		Stall_Seen(now);
	}
	else if (now - g_fStallSeen >= STALL_SECONDS)
	{
		Stall_Report(STALL_NO_SPAWN, humans, now - g_fStallSeen);
	}
}

static int Stall_Humans()
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client))
		{
			count++;
		}
	}
	return count;
}

/** Players the first round of the map does not wait for any more. */
static int Stall_Ready()
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client) && Stall_ReadyToPlay(GetClientTeam(client), GetEntProp(client, Prop_Send, "m_iDesiredPlayerClass")))
		{
			count++;
		}
	}
	return count;
}

/** A living robot or a tank: the wave is not stalled, only slow. */
static bool Stall_RobotsAlive()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsFakeClient(client) && IsPlayerAlive(client) && GetClientTeam(client) == Mvm_RobotTeam())
		{
			return true;
		}
	}
	return FindEntityByClassname(-1, "tank_boss") != -1;
}

static void Stall_Report(int kind, int humans, float idle)
{
	if (g_bStallReported[kind])
	{
		return;
	}
	g_bStallReported[kind] = true;
	char map[PLATFORM_MAX_PATH], popfile[PLATFORM_MAX_PATH], reason[384];
	GetCurrentMap(map, sizeof(map));
	Mvm_Popfile(popfile, sizeof(popfile));
	if (popfile[0] == '\0')
	{
		strcopy(popfile, sizeof(popfile), "no popfile");
	}
	if (kind == STALL_NO_SPAWN)
	{
		FormatEx(reason, sizeof(reason), "no robot spawned for %d s in wave %d of %d on %s (%s)",
			RoundToFloor(idle), Mvm_CurrentWave(), Mvm_TotalWaves(), map, popfile);
	}
	else
	{
		FormatEx(reason, sizeof(reason), "wave stuck at 0 for %d s with %d human(s) on %s (%s)",
			RoundToFloor(idle), humans, map, popfile);
	}
	LogMessage("titan-mvm: MvM stalled, %s", reason);
	TitanStaffAlert_Send("mvmStalled", reason);
}
