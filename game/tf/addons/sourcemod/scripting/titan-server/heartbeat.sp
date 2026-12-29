// titan-server: full status snapshot (legacy titan/heartbeat.sp). Queued as
// `server.heartbeat` (server-scoped, outbox) every 5 minutes and once a
// minute after a map start, when another mission was loaded (status.sp) and
// when the API answers again: the reconcile of the live document, which the
// status.sp events keep current between snapshots (a missed join or leave is
// fixed here). The server identity comes from the Bearer token.
// Also when the number of slots kept for Titan+ changed (#4821): members and
// staff who join or leave change it, and only a snapshot tells the website.
// It also carries the edicts in use (#410), how long the process has run and
// how the one before it ended (#412), for the staff alerts.

#define HEARTBEAT_INTERVAL 300.0
#define HEARTBEAT_AFTER_MAP_START 60.0
#define HEARTBEAT_AFTER_API_BACK 2.0
/** Seconds between looks at the number of kept slots. */
#define HEARTBEAT_KEPT_CHECK 5.0
// Written by game/server/crash-capture.sh at every stop; "file://" is an absolute path for OpenFile.
#define HEARTBEAT_LAST_EXIT "file:///srv/titan/last-exit"

// How the process before this one ended; 0 = the host does not write it down.
static int s_iLastExitAt;
static bool s_bLastExitClean;
static bool s_bHeartbeatLoaded;
/** Kept slots in the last snapshot; -1 = none was sent yet. */
static int s_iKeptTold = -1;

void Heartbeat_OnMapStart()
{
	if (!s_bHeartbeatLoaded)
	{
		s_bHeartbeatLoaded = true;
		Heartbeat_OnFirstMap();
	}
	// Once players reconnected after the map change, then every 5 minutes.
	CreateTimer(HEARTBEAT_AFTER_MAP_START, Timer_HeartbeatFirst, _, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(HEARTBEAT_INTERVAL, Timer_Heartbeat, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** The API answers again: the website forgot the wave and the players meanwhile, so tell it at once. */
void Heartbeat_OnApiBack()
{
	CreateTimer(HEARTBEAT_AFTER_API_BACK, Timer_Heartbeat, _, TIMER_FLAG_NO_MAPCHANGE);
}

/** Once per plugin load: reads the last exit (it cannot change while this process runs) and logs what is sent. */
static void Heartbeat_OnFirstMap()
{
	char line[64], ended[64] = "unknown, no /srv/titan/last-exit";
	if (Heartbeat_ReadLine(HEARTBEAT_LAST_EXIT, line, sizeof(line)))
	{
		if (Process_ParseExit(line, s_iLastExitAt, s_bLastExitClean))
		{
			FormatEx(ended, sizeof(ended), "%s at %d", s_bLastExitClean ? "clean" : "crash", s_iLastExitAt);
		}
		else
		{
			strcopy(ended, sizeof(ended), "unknown, /srv/titan/last-exit is not readable text");
		}
	}
	LogMessage("Heartbeat: process up %d s (-1 = unknown), %d of %d edicts in use, last exit %s",
		Heartbeat_Uptime(), Edicts_InUse(), GetMaxEntities(), ended);
}

/** First line of a file outside the game folder; false when there is none. */
static bool Heartbeat_ReadLine(const char[] path, char[] line, int maxlen)
{
	File file = OpenFile(path, "r");
	if (file == null)
	{
		return false;
	}
	bool read = file.ReadLine(line, maxlen);
	delete file;
	return read;
}

/** Seconds this process has run, from Linux itself, so a plugin reload keeps it; -1 = unknown. */
static int Heartbeat_Uptime()
{
	char stat[512], machine[64];
	if (!Heartbeat_ReadLine("file:///proc/self/stat", stat, sizeof(stat))
		|| !Heartbeat_ReadLine("file:///proc/uptime", machine, sizeof(machine)))
	{
		return -1;
	}
	return Process_Uptime(stat, machine);
}

/** The edicts, the uptime and the last exit; what is unknown is left out. */
static void Heartbeat_SetProcess(JSONObject payload)
{
	int inUse = Edicts_InUse();
	JSONObject entities = new JSONObject();
	entities.SetInt("count", inUse);
	entities.SetInt("limit", GetMaxEntities());
	entities.SetInt("peak", Edicts_TakePeak(inUse));
	payload.Set("entities", entities);
	delete entities;

	int uptime = Heartbeat_Uptime();
	if (uptime >= 0)
	{
		payload.SetInt("uptimeS", uptime);
	}
	if (s_iLastExitAt > 0)
	{
		JSONObject lastExit = new JSONObject();
		lastExit.SetInt("at", s_iLastExitAt);
		lastExit.SetBool("clean", s_bLastExitClean);
		payload.Set("lastExit", lastExit);
		delete lastExit;
	}
}

public Action Timer_Heartbeat(Handle timer)
{
	Heartbeat_Send();
	return Plugin_Continue;
}

/** Not before this: a snapshot drops players from the website who are still loading the new map. */
public Action Timer_HeartbeatFirst(Handle timer)
{
	Heartbeat_Send();
	CreateTimer(HEARTBEAT_KEPT_CHECK, Timer_HeartbeatKept, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

public Action Timer_HeartbeatKept(Handle timer)
{
	if (Reserved_IsStale(s_iKeptTold, Reserved_Kept()))
	{
		Heartbeat_Send();
	}
	return Plugin_Continue;
}

void Heartbeat_Send()
{
	if (!g_bApi)
	{
		return;
	}
	char state[32], map[PLATFORM_MAX_PATH], mission[PLATFORM_MAX_PATH];
	Status_GetRoundState(state, sizeof(state));
	Status_GetMapAndMission(map, sizeof(map), mission, sizeof(mission));
	Status_MissionSent(mission);

	int humans = Server_CountHumans();
	int hidden = FarmTarget_Find() != 0 ? 1 : 0; // on the server, but not a player (#1950)
	int connecting = GetClientCount(false) - humans - hidden - Server_CountAllBots() - Server_CountSourceTV();

	JSONObject payload = new JSONObject();
	payload.SetString("status", state);
	payload.SetString("map", map);
	payload.SetString("mission", mission);
	payload.SetString("hostname", g_sHostnameNoRegion);
	payload.SetInt("currentWave", Server_IsPlayingMvM() ? Server_MvMWave() : 0);
	payload.SetInt("totalWaves", Server_IsPlayingMvM() ? Server_MvMTotalWaves() : 0);
	payload.SetInt("players", humans);
	payload.SetInt("connecting", connecting > 0 ? connecting : 0);
	payload.SetInt("bots", Server_CountPlayingBots());
	payload.SetInt("slots", Status_Slots());
	s_iKeptTold = Reserved_Kept();
	payload.SetInt("reserved", s_iKeptTold);
	if (hidden > 0)
	{
		payload.SetInt("hidden", hidden);
	}
	payload.SetBool("locked", Status_Locked());
	Status_SetVersions(payload);
	Heartbeat_SetProcess(payload);

	JSONArray players = new JSONArray();
	char steamId[32];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Server_IsHuman(client) || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
		{
			continue;
		}
		JSONObject row = new JSONObject();
		row.SetString("steamId", steamId);
		Status_SetPlayer(row, client);
		row.SetInt("sessionTime", RoundToFloor(GetClientTime(client)));
		players.Push(row);
		delete row;
	}
	payload.Set("playerList", players);
	delete players;

	// titan-api's outbox health: lost or stuck events become visible on the
	// admin game-API page (and alert) instead of only in the local error log.
	if (GetFeatureStatus(FeatureType_Native, "TitanAPI_GetOutboxStats") == FeatureStatus_Available)
	{
		int depth, oldestAgeS, dropped24h;
		TitanApiState api = TitanAPI_GetOutboxStats(depth, oldestAgeS, dropped24h);
		JSONObject outbox = new JSONObject();
		outbox.SetInt("depth", depth);
		outbox.SetInt("oldestAgeS", oldestAgeS);
		outbox.SetInt("deadLetter24h", dropped24h);
		outbox.SetString("breaker", api == TitanApi_Degraded ? "degraded" : (api == TitanApi_Misconfigured ? "misconfigured" : "online"));
		payload.Set("outbox", outbox);
		delete outbox;
	}

	TitanAPI_Emit(0, TITAN_EV_SERVER_HEARTBEAT, payload, TITAN_EV_SERVER_HEARTBEAT_FLAGS);
	delete payload;
}
