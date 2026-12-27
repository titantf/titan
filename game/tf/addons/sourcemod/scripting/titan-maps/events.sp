// titan-maps: event payloads (packages/game-contract/src/domains/maps.ts).
// `Payload_*` build one payload from plain values (no client lookups), so the
// live test can print them for the harness to check against the contract;
// `Events_*` collect the values and emit through titan-api's outbox. Nothing
// here decides a value the server keeps: the server credits play time
// against the wall clock, decides who may rate and ignores reports from
// community and dev servers.

/* -------------------------------- payloads -------------------------------- */

JSONObject Payload_Loaded(const char[] crc, int size)
{
	JSONObject payload = new JSONObject();
	payload.SetString("map", g_sMap);
	if (crc[0] != '\0')
	{
		payload.SetString("bspCrc", crc);
	}
	else
	{
		payload.SetNull("bspCrc");
	}
	payload.SetInt("bspSize", size < 0 ? 0 : size);
	return payload;
}

/**
 * One `maps.playtime` payload taking at most MAP_PLAYTIME_MAX_SECONDS out of
 * `left` (PLAYTIME_SLOTS seconds by team and class); a slice that does not
 * fit is split, its rest stays in `left`. Null when `left` is empty.
 */
JSONObject Payload_PlayTime(int[] left)
{
	JSONArray slices = new JSONArray();
	int budget = MAP_PLAYTIME_MAX_SECONDS;
	for (int i = 0; i < PLAYTIME_SLOTS && budget > 0; i++)
	{
		if (left[i] <= 0)
		{
			continue;
		}
		int seconds = left[i] < budget ? left[i] : budget;
		JSONObject slice = new JSONObject();
		slice.SetInt("class", i % PLAYTIME_CLASSES);
		slice.SetInt("seconds", seconds);
		slice.SetInt("team", MAPS_TEAM_RED + i / PLAYTIME_CLASSES);
		slices.Push(slice);
		delete slice;
		left[i] -= seconds;
		budget -= seconds;
	}
	if (slices.Length == 0)
	{
		delete slices;
		return null;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("map", g_sMap);
	payload.Set("slices", slices);
	delete slices;
	return payload;
}

/** One side of a kill row (MapKillSide). */
JSONObject Payload_KillSide(const char[] steamId, int class, int team, const int pos[3])
{
	JSONObject side = new JSONObject();
	side.SetInt("class", class);
	side.SetString("steamId", steamId);
	side.SetInt("team", team);
	side.SetInt("x", Maps_Coord(pos[0]));
	side.SetInt("y", Maps_Coord(pos[1]));
	return side;
}

/** One kill row (MapKillRow); `killer` null = suicide or world, `assister` "" = none. */
JSONObject Payload_KillRow(JSONObject victim, JSONObject killer, const char[] assister)
{
	JSONObject row = new JSONObject();
	if (assister[0] != '\0')
	{
		row.SetString("assister", assister);
	}
	else
	{
		row.SetNull("assister");
	}
	if (killer != null)
	{
		row.Set("killer", killer);
	}
	else
	{
		row.SetNull("killer");
	}
	row.Set("victim", victim);
	return row;
}

JSONObject Payload_Kills(JSONArray rows)
{
	JSONObject payload = new JSONObject();
	payload.Set("kills", rows);
	payload.SetString("map", g_sMap);
	return payload;
}

JSONObject Payload_Objective(const char[] kind, int team, const int pos[3], JSONArray cappers)
{
	JSONObject payload = new JSONObject();
	payload.Set("cappers", cappers);
	payload.SetString("kind", kind);
	payload.SetString("map", g_sMap);
	payload.SetInt("team", team);
	payload.SetInt("x", Maps_Coord(pos[0]));
	payload.SetInt("y", Maps_Coord(pos[1]));
	return payload;
}

JSONObject Payload_RoundPlayer(const char[] steamId, int team, int bestLife)
{
	JSONObject row = new JSONObject();
	row.SetInt("bestLife", bestLife);
	row.SetString("steamId", steamId);
	row.SetInt("team", team);
	return row;
}

/** `left`: gone, away or on another team when the round ended. Only sent when true. */
JSONObject Payload_RoundPlayed(const char[] steamId, int team, int seconds, bool left)
{
	JSONObject row = new JSONObject();
	if (left)
	{
		row.SetBool("left", true);
	}
	row.SetInt("seconds", seconds);
	row.SetString("steamId", steamId);
	row.SetInt("team", team);
	return row;
}

/** winner: MAPS_TEAM_RED, MAPS_TEAM_BLU or 0 (stalemate). */
JSONObject Payload_RoundEnd(int winner, int seconds, int humans, JSONArray players, JSONArray played)
{
	JSONObject payload = new JSONObject();
	payload.SetInt("humans", humans);
	payload.SetString("map", g_sMap);
	payload.Set("played", played);
	payload.Set("players", players);
	payload.SetInt("seconds", seconds < 0 ? 0 : seconds);
	payload.SetString("winner", winner == MAPS_TEAM_RED ? "red" : (winner == MAPS_TEAM_BLU ? "blu" : "stalemate"));
	return payload;
}

JSONObject Payload_Rate(int stars)
{
	JSONObject payload = new JSONObject();
	payload.SetString("map", g_sMap);
	payload.SetInt("stars", stars);
	return payload;
}

JSONObject Payload_Feedback(const char[] text)
{
	JSONObject payload = new JSONObject();
	payload.SetString("map", g_sMap);
	payload.SetString("text", text);
	return payload;
}

/** choice: "ask", "later" or "never". */
JSONObject Payload_RatePrompt(const char[] choice)
{
	JSONObject payload = new JSONObject();
	payload.SetString("choice", choice);
	payload.SetString("map", g_sMap);
	return payload;
}

/* --------------------------------- emitters -------------------------------- */

static bool Events_Ready()
{
	return g_bApi && g_bMapValid;
}

/** `maps.loaded`: the map and its BSP's CRC32 ("" = unknown) and size. */
void Events_Loaded(const char[] crc, int size)
{
	if (!Events_Ready())
	{
		return;
	}
	JSONObject payload = Payload_Loaded(crc, size);
	TitanAPI_Emit(0, TITAN_EV_MAPS_LOADED, payload, TITAN_EV_MAPS_LOADED_FLAGS);
	delete payload;
}

/**
 * `maps.playtime` for one player. More than MAP_PLAYTIME_MAX_SECONDS (a
 * backlog) goes out as several events. The last event gets `callback` (when
 * given); returns false when nothing was queued.
 */
bool Events_PlayTime(int client, const int[] pending, TitanResultCallback callback = INVALID_FUNCTION, any data = 0)
{
	if (!Events_ReadyFor(client))
	{
		return false;
	}
	int left[PLAYTIME_SLOTS];
	for (int i = 0; i < PLAYTIME_SLOTS; i++)
	{
		left[i] = pending[i];
	}
	bool queued = false;
	JSONObject payload = Payload_PlayTime(left);
	while (payload != null)
	{
		JSONObject next = Payload_PlayTime(left);
		bool ok;
		if (next == null && callback != INVALID_FUNCTION)
		{
			ok = TitanAPI_EmitWithCallback(client, TITAN_EV_MAPS_PLAYTIME, payload, TITAN_EV_MAPS_PLAYTIME_FLAGS, callback, data);
		}
		else
		{
			ok = TitanAPI_Emit(client, TITAN_EV_MAPS_PLAYTIME, payload, TITAN_EV_MAPS_PLAYTIME_FLAGS);
		}
		delete payload;
		if (!ok)
		{
			delete next;
			return queued;
		}
		queued = true;
		payload = next;
	}
	return queued;
}

static bool Events_ReadyFor(int client)
{
	return Events_Ready() && Maps_IsTracked(client);
}

/** `maps.kills`: the buffered rows (at most MAP_KILLS_PER_EVENT, combat.sp flushes at that size). */
void Events_Kills(JSONArray rows)
{
	if (!Events_Ready() || rows.Length == 0)
	{
		return;
	}
	JSONObject payload = Payload_Kills(rows);
	TitanAPI_Emit(0, TITAN_EV_MAPS_KILLS, payload, TITAN_EV_MAPS_KILLS_FLAGS);
	delete payload;
}

/** `maps.objective`: kind "point", "flag" or "payload", at (x, y), with the human cappers. */
void Events_Objective(const char[] kind, int team, const int pos[3], const int[] cappers, int capperCount)
{
	if (!Events_Ready() || !Maps_IsPlayingTeam(team))
	{
		return;
	}
	JSONArray ids = new JSONArray();
	char steamId[24];
	for (int i = 0; i < capperCount; i++)
	{
		if (Maps_Earns(cappers[i]) && TitanAPI_GetSteamId64(cappers[i], steamId, sizeof(steamId)))
		{
			ids.PushString(steamId);
		}
	}
	JSONObject payload = Payload_Objective(kind, team, pos, ids);
	TitanAPI_Emit(0, TITAN_EV_MAPS_OBJECTIVE, payload, TITAN_EV_MAPS_OBJECTIVE_FLAGS);
	delete payload;
	delete ids;
}

/** `maps.round.end`: every human counts in `humans`; tracked humans who played it are listed. */
void Events_RoundEnd(int winner, int seconds)
{
	if (!Events_Ready())
	{
		return;
	}
	JSONArray players = new JSONArray();
	char steamId[24];
	int humans = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Maps_IsHuman(client))
		{
			continue;
		}
		humans++;
		int team = RoundTime_ResultTeam(client, winner);
		if (team != 0 && Maps_Earns(client) && TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
		{
			JSONObject row = Payload_RoundPlayer(steamId, team, Combat_RoundBestLife(client));
			players.Push(row);
			delete row;
		}
	}
	JSONArray played = RoundTime_Rows();
	JSONObject payload = Payload_RoundEnd(winner, seconds, humans, players, played);
	TitanAPI_Emit(0, TITAN_EV_MAPS_ROUND_END, payload, TITAN_EV_MAPS_ROUND_END_FLAGS);
	delete payload;
	delete played;
	delete players;
}
