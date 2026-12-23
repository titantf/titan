// titan-mvm: stall watch (#411). A broken MvM or Machine Attacks server used
// to sit idle until a player complained: robots that stop spawning in the
// middle of a wave, or a mission whose wave stays at 0 (no popfile, no
// objective resource). Every 15 s, with a human on the server:
// - no robot spawn: an active wave (mvm_begin_wave until it is won, lost or
//   the mission ends) with no robot spawned and none alive (no tank either)
//   for STALL_SECONDS;
// - wave at 0: the wave counter at 0 for STALL_SECONDS (not during a run,
//   whose endless batches have no wave count).
// Each incident is reported once: a line in the server log and
// `admin.log {kind: mvmStalled}` with the map and mission, the path of the
// other staff alerts (titan-admin's fail-open checks), which opens the
// server's `mvmStalled` alert on the staff game API page and pages the staff
// Discord channel. A robot spawn, a new wave or a map change ends it.

#define STALL_SECONDS 180.0
#define STALL_CHECK 15.0
#define STALL_NO_SPAWN 0
#define STALL_WAVE_ZERO 1

static bool g_bStallWave;
/** Last time robots were seen (spawn, alive or tank) in the active wave. */
static float g_fStallSeen = -1.0;
/** Since when the wave counter is 0 with a human on the server. */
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
	if (client > 0 && IsClientInGame(client) && IsFakeClient(client) && TF2_GetClientTeam(client) == TFTeam_Blue)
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
	if (Mvm_CurrentWave() == 0)
	{
		if (g_fStallZeroSince < 0.0)
		{
			g_fStallZeroSince = now;
		}
		else if (now - g_fStallZeroSince >= STALL_SECONDS)
		{
			Stall_Report(STALL_WAVE_ZERO, humans, now - g_fStallZeroSince);
		}
	}
	else
	{
		g_fStallZeroSince = -1.0;
		g_bStallReported[STALL_WAVE_ZERO] = false;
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

/** A living BLU bot or a tank: the wave is not stalled, only slow. */
static bool Stall_RobotsAlive()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsFakeClient(client) && IsPlayerAlive(client) && TF2_GetClientTeam(client) == TFTeam_Blue)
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
	int actor = Stall_Actor();
	if (actor == 0 || !Stall_CanEmit())
	{
		LogMessage("titan-mvm: MvM stalled, %s; staff alert not sent (no API, no admin capability or no player)", reason);
		return;
	}
	LogMessage("titan-mvm: MvM stalled, %s; staff alert sent", reason);
	char name[MAX_NAME_LENGTH];
	GetClientName(actor, name, sizeof(name));
	JSONObject payload = new JSONObject();
	payload.SetString("kind", "mvmStalled");
	payload.SetString("message", reason);
	payload.SetString("name", name);
	TitanAPI_Emit(actor, TITAN_EV_ADMIN_LOG, payload, TITAN_EV_ADMIN_LOG_FLAGS);
	delete payload;
}

/** The event's player: a RED defender if there is one, else any human. */
static int Stall_Actor()
{
	int any = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Mvm_IsHuman(client))
		{
			continue;
		}
		if (TF2_GetClientTeam(client) == TFTeam_Red)
		{
			return client;
		}
		if (any == 0)
		{
			any = client;
		}
	}
	return any;
}

/** `admin.*` events need the server's `admin` capability (official servers, §9.2). */
static bool Stall_CanEmit()
{
	if (!g_bApi)
	{
		return false;
	}
	int count;
	if (TitanAPI_GetServerInt("server.capabilities.length", count))
	{
		char path[48], value[16];
		for (int i = 0; i < count; i++)
		{
			FormatEx(path, sizeof(path), "server.capabilities.%d", i);
			if (TitanAPI_GetServerString(path, value, sizeof(value)) && StrEqual(value, "admin"))
			{
				return true;
			}
		}
		return false;
	}
	char trust[16];
	return TitanAPI_GetServerString("server.trust", trust, sizeof(trust)) && StrEqual(trust, "official");
}
