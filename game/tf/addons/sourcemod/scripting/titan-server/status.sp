// titan-server: live server status events (docs/game/SERVER-STATUS.md).
// The moment something changes, a small server-scoped event goes through the
// titan-api outbox: `server.map` (map start), `server.round` (round state and
// MvM waves) and `server.player` (join, team, class or AFK change, leave). The
// backend applies each to the server's live document; liveness, name, map and
// counts come from its A2S poller. heartbeat.sp sends the full reconcile
// snapshot every 5 minutes. Shared state readers used by both live here.

static int s_iTeam[MAXPLAYERS + 1];
static int s_iClass[MAXPLAYERS + 1];
static bool s_bListed[MAXPLAYERS + 1];
static char s_sRoundState[32];
static bool s_bMapSent;                    // `server.map` of this map went out
static char s_sMission[PLATFORM_MAX_PATH]; // the mission the website was told last

// titan-mvm puts the file name back within a second when a mission wrote a title over it (#1981).
#define STATUS_MISSION_SECONDS 2.0

void Status_Init()
{
	HookEvent("teamplay_round_start", Status_OnRoundStateEvent, EventHookMode_PostNoCopy);
	HookEvent("teamplay_waiting_ends", Status_OnRoundStateEvent, EventHookMode_PostNoCopy);
	HookEvent("teamplay_waiting_begins", Status_OnWaitingBegins, EventHookMode_PostNoCopy);
	HookEvent("teamplay_setup_finished", Status_OnRoundStart, EventHookMode_PostNoCopy);
	HookEvent("arena_round_start", Status_OnRoundStart, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_win", Status_OnRoundEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_begin_wave", Status_OnRoundStart, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Status_OnRoundEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", Status_OnRoundEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_mission_complete", Status_OnRoundEnd, EventHookMode_PostNoCopy);
	HookEventEx("mvm_reset_stats", Status_OnMissionReset, EventHookMode_PostNoCopy);
	HookEvent("player_team", Status_OnPlayerTeam);
	HookEvent("player_spawn", Status_OnPlayerSpawn);
}

void Status_OnMapStart()
{
	s_bMapSent = false;
	s_sRoundState[0] = '\0';
	// The MvM popfile and the configs are loaded a moment after OnMapStart.
	CreateTimer(3.0, Timer_StatusMap, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_StatusMap(Handle timer)
{
	Status_SendMap();
	s_bMapSent = true;
	Status_SendRound(false);
	return Plugin_Stop;
}

/* ------------------------------ state readers ------------------------------ */

/** Map display name and MvM mission (mission removed from the map name). */
void Status_GetMapAndMission(char[] map, int mapLen, char[] mission, int missionLen)
{
	Server_GetMapName(map, mapLen);
	Server_GetMissionName(mission, missionLen);
	if (mission[0] != '\0')
	{
		char cut[PLATFORM_MAX_PATH];
		FormatEx(cut, sizeof(cut), "_%s", mission);
		ReplaceString(map, mapLen, cut, "");
		ReplaceString(map, mapLen, mission, "");
	}
}

/** "In Wave" | "In Round" | "Waiting" | "Setup" (legacy heartbeat states). */
void Status_GetRoundState(char[] state, int maxlen)
{
	if (GameRules_GetRoundState() == RoundState_RoundRunning)
	{
		strcopy(state, maxlen, Server_IsMvM() ? "In Wave" : "In Round");
	}
	else if (GameRules_GetProp("m_bInWaitingForPlayers"))
	{
		strcopy(state, maxlen, "Waiting");
	}
	else
	{
		strcopy(state, maxlen, "Setup");
	}
}

/** Visible slots (sv_visiblemaxplayers on MvM, else MaxClients). */
int Status_Slots()
{
	ConVar visibleMax = FindConVar("sv_visiblemaxplayers");
	return (Server_IsMvM() && visibleMax != null && visibleMax.IntValue > 0) ? visibleMax.IntValue : MaxClients;
}

bool Status_Locked()
{
	char text[256];
	ConVar password = FindConVar("sv_password");
	if (password == null)
	{
		return false;
	}
	password.GetString(text, sizeof(text));
	return text[0] != '\0';
}

/** pluginVersion, smVersion and gameVersion (patch) of this server. */
void Status_SetVersions(JSONObject payload)
{
	char text[64];
	payload.SetString("pluginVersion", TITAN_VERSION);
	ConVar smVersion = FindConVar("sourcemod_version");
	text[0] = '\0';
	if (smVersion != null)
	{
		smVersion.GetString(text, sizeof(text));
	}
	payload.SetString("smVersion", text);
	IntToString(Server_GetPatchVersion(), text, sizeof(text));
	payload.SetString("gameVersion", text);
}

/** Scoreboard score (player resource), else frags. */
int Status_Score(int client)
{
	int resource = GetPlayerResourceEntity();
	if (resource != -1 && HasEntProp(resource, Prop_Send, "m_iTotalScore"))
	{
		return GetEntProp(resource, Prop_Send, "m_iTotalScore", _, client);
	}
	return GetClientFrags(client);
}

/** The API refuses a whole row with a field it does not know: `afk` waits until it says it reads it (#200). */
static bool s_bApiReadsAfk;

/** name, team, class, score and AFK state of a human (steamId is set by the caller). */
void Status_SetPlayer(JSONObject row, int client)
{
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	row.SetString("name", name);
	row.SetInt("team", GetClientTeam(client));
	row.SetInt("class", view_as<int>(TF2_GetPlayerClass(client)));
	row.SetInt("score", Status_Score(client));
	if (s_bApiReadsAfk)
	{
		row.SetBool("afk", TitanAfk_Is(client));
	}
}

/* --------------------------------- events ---------------------------------- */

/** `mission` is on its way to the website (`server.map` or a snapshot). */
void Status_MissionSent(const char[] mission)
{
	strcopy(s_sMission, sizeof(s_sMission), mission);
}

/** The mission was restarted or another one was loaded on this map (at the map start, or by a vote). */
public void Status_OnMissionReset(Event event, const char[] name, bool dontBroadcast)
{
	CreateTimer(STATUS_MISSION_SECONDS, Timer_StatusMission, _, TIMER_FLAG_NO_MAPCHANGE);
}

/** `server.round` has no mission in it: a new one goes out with a snapshot. */
public Action Timer_StatusMission(Handle timer)
{
	if (!s_bMapSent)
	{
		return Plugin_Stop; // the map's own report is about to name it
	}
	char map[PLATFORM_MAX_PATH], mission[PLATFORM_MAX_PATH];
	Status_GetMapAndMission(map, sizeof(map), mission, sizeof(mission));
	if (!StrEqual(mission, s_sMission))
	{
		Heartbeat_Send();
	}
	return Plugin_Stop;
}

void Status_SendMap()
{
	if (!g_bApi)
	{
		return;
	}
	char map[PLATFORM_MAX_PATH], mission[PLATFORM_MAX_PATH];
	Status_GetMapAndMission(map, sizeof(map), mission, sizeof(mission));
	Status_MissionSent(mission);
	JSONObject payload = new JSONObject();
	payload.SetString("map", map);
	payload.SetString("mission", mission);
	payload.SetString("hostname", g_sHostnameNoRegion);
	payload.SetInt("slots", Status_Slots());
	payload.SetInt("reserved", Reserved_Kept());
	payload.SetBool("locked", Status_Locked());
	payload.SetInt("totalWaves", Server_IsPlayingMvM() ? Server_MvMTotalWaves() : 0);
	Status_SetVersions(payload);
	TitanAPI_Emit(0, TITAN_EV_SERVER_MAP, payload, TITAN_EV_SERVER_MAP_FLAGS);
	delete payload;
}

/** Report the round state (and wave); `force` sends it even when unchanged. */
void Status_SendRound(bool force, const char[] forcedState = "")
{
	if (!g_bApi)
	{
		return;
	}
	char state[32];
	if (forcedState[0] != '\0')
	{
		strcopy(state, sizeof(state), forcedState);
	}
	else
	{
		Status_GetRoundState(state, sizeof(state));
	}
	bool mvm = Server_IsPlayingMvM();
	if (!force && !mvm && StrEqual(state, s_sRoundState))
	{
		return;
	}
	strcopy(s_sRoundState, sizeof(s_sRoundState), state);
	JSONObject payload = new JSONObject();
	payload.SetString("status", state);
	payload.SetInt("currentWave", mvm ? Server_MvMWave() : 0);
	payload.SetInt("totalWaves", mvm ? Server_MvMTotalWaves() : 0);
	TitanAPI_Emit(0, TITAN_EV_SERVER_ROUND, payload, TITAN_EV_SERVER_ROUND_FLAGS);
	delete payload;
}

static void Status_SendPlayer(int client, const char[] action)
{
	char steamId[32];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("action", action);
	payload.SetString("steamId", steamId);
	if (StrEqual(action, "leave"))
	{
		payload.SetString("name", "");
	}
	else
	{
		Status_SetPlayer(payload, client);
	}
	TitanAPI_Emit(0, TITAN_EV_SERVER_PLAYER, payload, TITAN_EV_SERVER_PLAYER_FLAGS);
	delete payload;
}

void Status_OnClientJoined(int client)
{
	if (!Server_IsHuman(client))
	{
		return;
	}
	s_iTeam[client] = GetClientTeam(client);
	s_iClass[client] = view_as<int>(TF2_GetPlayerClass(client));
	s_bListed[client] = true;
	Status_SendPlayer(client, "join");
}

/** A new connection in this slot, also after a map change: nothing is reported yet. */
void Status_OnClientConnected(int client)
{
	s_bListed[client] = false;
}

/**
 * The player leaves. Not OnClientDisconnect: titan-api may have forgotten the
 * SteamID by then, and at a map change that runs before OnMapEnd. Clients
 * reconnect across a map change: no leave (and a fresh join after).
 */
void Status_OnPlayerUnloading(int client, bool mapChange)
{
	bool listed = s_bListed[client];
	s_bListed[client] = false;
	if (listed && !mapChange)
	{
		Status_SendPlayer(client, "leave");
	}
}

/** Send an update when the team or class differs from what was reported. */
static void Status_CheckPlayer(int client, int team)
{
	if (!s_bListed[client] || !Server_IsHuman(client))
	{
		return;
	}
	int class = view_as<int>(TF2_GetPlayerClass(client));
	if (team == s_iTeam[client] && class == s_iClass[client])
	{
		return;
	}
	s_iTeam[client] = team;
	s_iClass[client] = class;
	Status_SendPlayer(client, "update");
}

/** Bootstrap (re)loaded: does this API read `afk`? An older one does not say so. */
void Status_OnBootstrap()
{
	int reads;
	s_bApiReadsAfk = g_bApi && TitanAPI_GetServerInt("server.readsAfk", reads) && reads != 0;
}

/** The player went AFK or came back: the site shows them as away or not (#200). */
void Status_OnAfkChanged(int client)
{
	if (s_bApiReadsAfk && s_bListed[client] && Server_IsHuman(client))
	{
		Status_SendPlayer(client, "update");
	}
}

public void Status_OnPlayerTeam(Event event, const char[] name, bool dontBroadcast)
{
	if (event.GetBool("disconnect"))
	{
		return;
	}
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0)
	{
		// Fired before the team changes: report the new team from the event.
		Status_CheckPlayer(client, event.GetInt("team"));
	}
}

public void Status_OnPlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && IsClientInGame(client))
	{
		Status_CheckPlayer(client, GetClientTeam(client));
	}
}

public void Status_OnRoundStateEvent(Event event, const char[] name, bool dontBroadcast)
{
	Status_SendRound(false);
}

public void Status_OnWaitingBegins(Event event, const char[] name, bool dontBroadcast)
{
	Status_SendRound(true, "Waiting");
}

/** Setup finished, arena round or MvM wave started (legacy heartbeat round start). */
public void Status_OnRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	Status_SendRound(true, Server_IsMvM() ? "In Wave" : "In Round");
}

public void Status_OnRoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	Status_SendRound(true, "Setup");
}
