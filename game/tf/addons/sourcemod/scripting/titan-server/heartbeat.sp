// titan-server: full status snapshot (legacy titan/heartbeat.sp). Queued as
// `server.heartbeat` (server-scoped, outbox) every 5 minutes and once a
// minute after a map start: the reconcile of the live document, which the
// status.sp events keep current between snapshots (a missed join or leave is
// fixed here). The server identity comes from the Bearer token.

#define HEARTBEAT_INTERVAL 300.0
#define HEARTBEAT_AFTER_MAP_START 60.0

void Heartbeat_OnMapStart()
{
	// Once players reconnected after the map change, then every 5 minutes.
	CreateTimer(HEARTBEAT_AFTER_MAP_START, Timer_Heartbeat, _, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(HEARTBEAT_INTERVAL, Timer_Heartbeat, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_Heartbeat(Handle timer)
{
	Heartbeat_Send();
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

	int humans = Server_CountHumans();
	int connecting = GetClientCount(false) - humans - Server_CountAllBots() - Server_CountSourceTV();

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
	payload.SetBool("locked", Status_Locked());
	Status_SetVersions(payload);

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
