// titan-server: when did a player's game stop answering, and what was going on
// (AttackonTeufort/AOT#94, #1453)? Log only: nobody who is in the game is kicked or slowed down (droploading.sp
// gives back the seat of a game that stopped while it joined).
//
// A TF2 client that crashes says nothing. Its connection just goes quiet, and
// the player leaves with "timed out" once Steam reports that the game is gone,
// often more than ten seconds later. sv_timeout is 9999 here (the engine caps
// it at an hour), so a lost connection alone does not end like that. The log
// had only the late line, so nothing could be matched to the crash itself.
//
//   [Drop] [U:1:123] silent: entered=14s page=5s round=8s wave=-1s spawn=2s team=2
//     class=1 alive=1 health=125 items=45*,23,0 mat_queue_mode=2 mat_dxlevel=95 mat_hdr_level=2
//     cl_ragdoll_physics_enable=1 map=<map> players=3 robots=22 edicts=548 glows=0 top=tf_wearable:41,...
//   [Drop] [U:1:123] back after 6s
//   [Drop] [U:1:123] gone after 12s: timed out
//
// "silent" is written DROPWATCH_QUIET seconds after the last packet: the times
// in it are already moved back to that packet. "back" means lag, "gone" with
// "timed out" means the game closed or crashed. round = since the round (or the
// mission) started, wave = since the wave began, page = since the welcome page
// opened (join.sp), spawn = since the player last spawned, -1 = not yet. items =
// the item numbers of the weapons, * = in the hands: a Scout's game can hang
// right after the spawn, and only some weapons seem to do it (#2073).
// cl_ragdoll_physics_enable=0 is the setting of the game that crashed while it
// made a dead body (#1453). Three or more players at once also get one "[Drop] group:" line (dropgroup.sp),
// and those who crash while they load a map one "[Drop] loading group:" line (droploading.sp).

#define DROPWATCH_TICK 1.0
// CNetChan::IsTimingOut: the engine's own limit for "connection problem".
#define DROPWATCH_QUIET 4.0
#define DROPWATCH_TOP 8
#define DROPWATCH_CLASS 48

static const char g_sDropCvars[][] = { "mat_queue_mode", "mat_dxlevel", "mat_hdr_level", "cl_ragdoll_physics_enable" };

static float s_fDropEntered[MAXPLAYERS + 1];
static float s_fDropSilent[MAXPLAYERS + 1]; // time of the last packet, 0 = answers
static char s_sDropCvar[MAXPLAYERS + 1][sizeof(g_sDropCvars)][8];
static float s_fDropPage[MAXPLAYERS + 1];
static float s_fDropSpawn[MAXPLAYERS + 1];
static float s_fDropRound;
static float s_fDropWave;

void DropWatch_Init()
{
	HookEvent("player_disconnect", Event_DropWatchDisconnect, EventHookMode_Pre);
	HookEvent("player_spawn", Event_DropWatchSpawn);
	HookEvent("teamplay_round_start", Event_DropWatchRound, EventHookMode_PostNoCopy);
	HookEvent("mvm_begin_wave", Event_DropWatchWave, EventHookMode_PostNoCopy);
	CreateTimer(DROPWATCH_TICK, Timer_DropWatch, _, TIMER_REPEAT);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			DropWatch_OnClientPutInServer(client);
		}
	}
}

void DropWatch_OnMapStart()
{
	s_fDropRound = 0.0;
	s_fDropWave = 0.0;
	DropLoading_OnMapStart();
}

void DropWatch_OnClientConnected(int client)
{
	s_fDropPage[client] = 0.0;
	DropLoading_OnClientConnected(client);
}

/** The welcome page is opening in this player's game (join.sp). */
void DropWatch_OnWelcomePage(int client)
{
	s_fDropPage[client] = GetEngineTime();
}

void DropWatch_OnClientPutInServer(int client)
{
	DropLoading_OnClientPutInServer(client);
	s_fDropEntered[client] = GetEngineTime();
	s_fDropSilent[client] = 0.0;
	s_fDropSpawn[client] = 0.0;
	for (int i = 0; i < sizeof(g_sDropCvars); i++)
	{
		strcopy(s_sDropCvar[client][i], sizeof(s_sDropCvar[][]), "?");
		if (!IsFakeClient(client))
		{
			QueryClientConVar(client, g_sDropCvars[i], OnQuery_DropWatch, i);
		}
	}
}

public void OnQuery_DropWatch(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue, any index)
{
	if (result != ConVarQuery_Okay || client < 1 || client > MaxClients)
	{
		return;
	}
	// The player's game sends this text: only a number is taken from it.
	IntToString(StringToInt(cvarValue), s_sDropCvar[client][index], sizeof(s_sDropCvar[][]));
}

public void Event_DropWatchSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0)
	{
		s_fDropSpawn[client] = GetEngineTime();
	}
}

public void Event_DropWatchRound(Event event, const char[] name, bool dontBroadcast)
{
	s_fDropRound = GetEngineTime();
	s_fDropWave = 0.0;
}

public void Event_DropWatchWave(Event event, const char[] name, bool dontBroadcast)
{
	s_fDropWave = GetEngineTime();
}

public Action Timer_DropWatch(Handle timer)
{
	// Counted once, also when many players go silent together.
	char scene[512];
	float now = GetEngineTime();
	bool dropped = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || IsFakeClient(client))
		{
			continue;
		}
		bool silent = IsClientTimingOut(client);
		if (silent && s_fDropSilent[client] == 0.0)
		{
			s_fDropSilent[client] = now - DROPWATCH_QUIET;
			dropped = true;
			if (scene[0] == '\0')
			{
				DropWatch_Scene(scene, sizeof(scene));
			}
			DropWatch_LogSilent(client, scene);
		}
		else if (!silent && s_fDropSilent[client] != 0.0)
		{
			char id[32];
			DropWatch_Id(client, id, sizeof(id));
			LogMessage("[Drop] %s back after %ds", id, RoundToFloor(now - s_fDropSilent[client]));
			s_fDropSilent[client] = 0.0;
		}
	}
	if (dropped)
	{
		DropGroup_OnSilent(s_fDropSilent, now - DROPWATCH_QUIET, now);
	}
	DropGroup_Tick(now);
	DropLoading_Tick(s_fDropSilent, now, DROPWATCH_QUIET);
	return Plugin_Continue;
}

public Action Event_DropWatchDisconnect(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client < 1)
	{
		return Plugin_Continue;
	}
	// The reason can hold the player's name: only the kind is logged.
	char reason[128], id[32];
	event.GetString("reason", reason, sizeof(reason));
	bool timedOut = StrContains(reason, "timed out") != -1;
	DropLoading_OnDisconnect(client, timedOut);
	if (s_fDropSilent[client] == 0.0 || IsFakeClient(client))
	{
		return Plugin_Continue;
	}
	DropWatch_Id(client, id, sizeof(id));
	LogMessage("[Drop] %s gone after %ds: %s", id, RoundToFloor(GetEngineTime() - s_fDropSilent[client]),
		timedOut ? "timed out" : "other");
	s_fDropSilent[client] = 0.0;
	return Plugin_Continue;
}

static void DropWatch_LogSilent(int client, const char[] scene)
{
	char id[32], cvars[160], items[64];
	DropWatch_Id(client, id, sizeof(id));
	DropWatch_Items(client, items, sizeof(items));
	for (int i = 0; i < sizeof(g_sDropCvars); i++)
	{
		Format(cvars, sizeof(cvars), "%s %s=%s", cvars, g_sDropCvars[i], s_sDropCvar[client][i]);
	}
	float last = s_fDropSilent[client];
	LogMessage("[Drop] %s silent: entered=%ds page=%ds round=%ds wave=%ds spawn=%ds team=%d class=%d alive=%d health=%d items=%s%s %s",
		id, DropWatch_Since(s_fDropEntered[client], last), DropWatch_Since(s_fDropPage[client], last),
		DropWatch_Since(s_fDropRound, last), DropWatch_Since(s_fDropWave, last), DropWatch_Since(s_fDropSpawn[client], last),
		GetClientTeam(client), view_as<int>(TF2_GetPlayerClass(client)), IsPlayerAlive(client), GetClientHealth(client),
		items, cvars, scene);
}

/** The item numbers of the player's weapons, "45*,23,0": * is the one in the hands. "-" without weapons. */
static void DropWatch_Items(int client, char[] items, int maxlen)
{
	items[0] = '\0';
	int held = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	for (int slot = TFWeaponSlot_Primary; slot <= TFWeaponSlot_Item2; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		int item = Titan_GetWeaponIndex(weapon);
		if (item != -1)
		{
			Format(items, maxlen, "%s%s%d%s", items, items[0] == '\0' ? "" : ",", item, weapon == held ? "*" : "");
		}
	}
	if (items[0] == '\0')
	{
		strcopy(items, maxlen, "-");
	}
}

/** Whole seconds from `start` to `end`, -1 when it never started. */
static int DropWatch_Since(float start, float end)
{
	if (start == 0.0)
	{
		return -1;
	}
	return end > start ? RoundToFloor(end - start) : 0;
}

static void DropWatch_Id(int client, char[] id, int maxlen)
{
	if (!GetClientAuthId(client, AuthId_Steam3, id, maxlen))
	{
		strcopy(id, maxlen, "unknown");
	}
}

/** The map, how full the server is and which entities it has most of. */
static void DropWatch_Scene(char[] scene, int maxlen)
{
	int players, robots, glows, edicts;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			edicts++;
			if (IsFakeClient(client))
			{
				robots += IsPlayerAlive(client) ? 1 : 0;
			}
			else
			{
				players++;
			}
			if (HasEntProp(client, Prop_Send, "m_bGlowEnabled") && GetEntProp(client, Prop_Send, "m_bGlowEnabled") != 0)
			{
				glows++;
			}
		}
	}

	StringMap counts = new StringMap();
	char classname[DROPWATCH_CLASS];
	int maxEntities = GetMaxEntities();
	for (int entity = MaxClients + 1; entity < maxEntities; entity++)
	{
		if (!IsValidEdict(entity) || !GetEntityClassname(entity, classname, sizeof(classname)))
		{
			continue;
		}
		int count = 0;
		counts.GetValue(classname, count);
		counts.SetValue(classname, count + 1);
		edicts++;
	}

	char map[PLATFORM_MAX_PATH];
	Server_GetMapName(map, sizeof(map));
	Format(scene, maxlen, "map=%s players=%d robots=%d edicts=%d glows=%d top=", map, players, robots, edicts, glows);
	StringMapSnapshot names = counts.Snapshot();
	for (int rank = 0; rank < DROPWATCH_TOP; rank++)
	{
		int most = 0;
		char best[DROPWATCH_CLASS];
		for (int i = 0; i < names.Length; i++)
		{
			int count = 0;
			names.GetKey(i, classname, sizeof(classname));
			if (counts.GetValue(classname, count) && count > most)
			{
				most = count;
				strcopy(best, sizeof(best), classname);
			}
		}
		if (most == 0)
		{
			break;
		}
		counts.Remove(best);
		Format(scene, maxlen, "%s%s%s:%d", scene, rank == 0 ? "" : ",", best, most);
	}
	delete names;
	delete counts;
}
