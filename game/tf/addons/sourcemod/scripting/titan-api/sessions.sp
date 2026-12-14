// titan-api: player sessions (§4.5). session.start on connect, session.end on
// a real drop, map-change parking in the `sessions` table (a player back on
// the next map keeps the session), and the backstops that end parked or stale
// sessions.

static char s_SessionPayload[2048];

/** Connect (OnClientAuthorized: SteamID64 known, before PostAdminCheck). */
void Players_OnAuthorized(int client)
{
	if (!IsHumanClient(client) || Players_HasSession(client))
	{
		return;
	}
	char steamid[STEAMID_LEN];
#if defined TITAN_LIVETEST
	if (!Livetest_PlayerSteamId(client, steamid, sizeof(steamid))
		&& !GetClientAuthId(client, AuthId_SteamID64, steamid, sizeof(steamid), true))
#else
	if (!GetClientAuthId(client, AuthId_SteamID64, steamid, sizeof(steamid), true))
#endif
	{
		return;
	}
	Players_InitState(client);
	strcopy(g_sSteamId[client], sizeof(g_sSteamId[]), steamid);

	// Map-change reconnect or plugin reload: same SteamID64 and userid → same session.
	bool attached = Players_ReadSessionRow(steamid, GetClientUserId(client), g_sSessionId[client], sizeof(g_sSessionId[]), g_iSessionStart[client])
		&& g_sSessionId[client][0] != '\0';
	if (attached)
	{
		Players_SetMapEnd(steamid, 0);
	}
	else
	{
		Store_Begin();
		bool ok = Players_StartSession(client);
		if (ok)
		{
			Store_Commit();
		}
		else
		{
			Store_Rollback();
		}
	}
	Players_LoadCache(client);
	Players_FetchSnapshot(client, "");
}

/** Lazy session start for an emit before OnClientAuthorized ran (§4.2 step 2). Inside a transaction. */
bool Players_EnsureSession(int client)
{
	if (Players_HasSession(client))
	{
		return true;
	}
	if (!IsClientAuthorized(client))
	{
		return false;
	}
	char steamid[STEAMID_LEN];
#if defined TITAN_LIVETEST
	if (!Livetest_PlayerSteamId(client, steamid, sizeof(steamid))
		&& !GetClientAuthId(client, AuthId_SteamID64, steamid, sizeof(steamid), true))
#else
	if (!GetClientAuthId(client, AuthId_SteamID64, steamid, sizeof(steamid), true))
#endif
	{
		return false;
	}
	if (g_Flat[client] == null)
	{
		Players_InitState(client);
	}
	strcopy(g_sSteamId[client], sizeof(g_sSteamId[]), steamid);
	return Players_StartSession(client);
}

/**
 * The `sessions` row of `steamid` (of that `userid` too when it is not 0):
 * its session id and start time. False when there is no such row.
 */
static bool Players_ReadSessionRow(const char[] steamid, int userid, char[] sessionId, int maxlen, int &startedAt)
{
	DBStatement stmt;
	if (userid != 0)
	{
		stmt = Store_Prepare("SELECT session_id, started_at FROM sessions WHERE steamid = ? AND userid = ?");
	}
	else
	{
		stmt = Store_Prepare("SELECT session_id, started_at FROM sessions WHERE steamid = ?");
	}
	if (stmt == null)
	{
		return false;
	}
	SQL_BindParamString(stmt, 0, steamid, false);
	if (userid != 0)
	{
		SQL_BindParamInt(stmt, 1, userid);
	}
	bool found = Store_Exec(stmt) && SQL_FetchRow(stmt);
	if (found)
	{
		SQL_FetchString(stmt, 0, sessionId, maxlen);
		startedAt = SQL_FetchInt(stmt, 1);
	}
	delete stmt;
	return found;
}

/** Park (`at` = now) or re-attach (`at` = 0) the session row of `steamid` across a map change. */
static void Players_SetMapEnd(const char[] steamid, int at)
{
	DBStatement stmt = Store_Prepare("UPDATE sessions SET map_end_at = ? WHERE steamid = ?");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamInt(stmt, 0, at);
	SQL_BindParamString(stmt, 1, steamid, false);
	Store_Exec(stmt);
	delete stmt;
}

/** A session event payload into s_SessionPayload (compact, sorted keys). Deletes `payload`. */
static bool Players_SerializeSessionPayload(JSONObject payload)
{
	bool ok = payload.ToString(s_SessionPayload, sizeof(s_SessionPayload), JSON_COMPACT | JSON_SORT_KEYS);
	delete payload;
	return ok;
}

/** Emit session.start (its own id is the session id) and record the sessions row. Inside a transaction. */
static bool Players_StartSession(int client)
{
	int now = TitanAPI_NowInternal();
	// A row left from a previous connection of this player (dropped during a
	// map change and back with a new userid): end that session first, or it
	// would never get its session.end.
	char oldSession[EVENT_ID_LEN];
	oldSession[0] = '\0';
	int oldStart = 0;
	if (Players_ReadSessionRow(g_sSteamId[client], 0, oldSession, sizeof(oldSession), oldStart) && oldSession[0] != '\0')
	{
		Players_EmitSessionEnd(g_sSteamId[client], oldSession, "reconnect", now - oldStart, now);
	}
	int seq = Outbox_Insert(g_sSteamId[client], "", "session.start", "session", "{}", 1, now, false);
	if (seq <= 0)
	{
		return false;
	}
	char sessionId[EVENT_ID_LEN];
	MakeEventId(seq, sessionId, sizeof(sessionId));

	char name[MAX_NAME_LENGTH], ip[64], country[3];
	GetClientName(client, name, sizeof(name));
	GetClientIP(client, ip, sizeof(ip), true);
	if (!GeoipCode2(ip, country))
	{
		country[0] = '\0';
	}
	JSONObject payload = new JSONObject();
	payload.SetString("sessionId", sessionId);
	payload.SetString("name", name);
	payload.SetString("country", country);
	payload.SetString("ip", ip);
	payload.SetString("map", g_sMap);
	payload.SetInt("team", IsClientInGame(client) ? GetClientTeam(client) : 0);
	if (!Players_SerializeSessionPayload(payload))
	{
		return false;
	}
	Outbox_SetPayload(seq, s_SessionPayload, sessionId);

	DBStatement stmt = Store_Prepare("INSERT INTO sessions (userid, steamid, session_id, started_at, map_end_at) VALUES (?, ?, ?, ?, 0) ON CONFLICT(steamid) DO UPDATE SET userid = excluded.userid, session_id = excluded.session_id, started_at = excluded.started_at, map_end_at = 0");
	if (stmt == null)
	{
		return false;
	}
	SQL_BindParamInt(stmt, 0, GetClientUserId(client));
	SQL_BindParamString(stmt, 1, g_sSteamId[client], false);
	SQL_BindParamString(stmt, 2, sessionId, false);
	SQL_BindParamInt(stmt, 3, now);
	bool ok = Store_Exec(stmt);
	delete stmt;
	if (ok)
	{
		strcopy(g_sSessionId[client], sizeof(g_sSessionId[]), sessionId);
		g_iSessionStart[client] = now;
		// Not deadline-bound, but flushed right away (the snapshot needs the profile).
		g_bFlushRequested = true;
	}
	return ok;
}

/**
 * A disconnect that is a map-change transition. SourceMod runs every
 * client's OnClientDisconnect at level shutdown BEFORE OnMapEnd, so the
 * OnMapEnd flag alone is never set in time: titan-api also sets it from the
 * changelevel/map command listeners, and a disconnect without a preceding
 * `player_disconnect` game event (the engine fires it for every real drop —
 * kick, timeout, quit — but not on a level change) is a transition too. A
 * player who does not come back ends with `mapchange-timeout`.
 */
static bool Players_IsMapChangeDisconnect(int client)
{
	return g_bMapEnding || g_sDisconnectReason[client][0] == '\0';
}

void Players_OnDisconnect(int client)
{
	if (!Players_HasSession(client))
	{
		if (g_Flat[client] != null || g_sSteamId[client][0] != '\0')
		{
			Players_Free(client);
		}
		return;
	}
	bool mapChange = Players_IsMapChangeDisconnect(client);
	Call_StartForward(g_fwdPlayerUnloading);
	Call_PushCell(client);
	Call_PushCell(mapChange);
	Call_Finish();

	// Flush trigger: disconnect (the last chance for counters and settings).
	Counters_Flush(client);
	Players_FlushSettings(client);
	int now = TitanAPI_NowInternal();
	if (mapChange)
	{
		Players_SetMapEnd(g_sSteamId[client], now);
	}
	else
	{
		char reason[128];
		strcopy(reason, sizeof(reason), g_sDisconnectReason[client]);
		Players_EmitSessionEnd(g_sSteamId[client], g_sSessionId[client], reason[0] != '\0' ? reason : "disconnect",
			now - g_iSessionStart[client], now);
	}
	Players_Free(client);
}

/** session.end + delete the sessions row, in one transaction. */
static void Players_EmitSessionEnd(const char[] steamid, const char[] sessionId, const char[] reason, int seconds, int occurredAt)
{
	JSONObject payload = new JSONObject();
	payload.SetString("sessionId", sessionId);
	payload.SetString("reason", reason);
	payload.SetInt("sessionSeconds", seconds < 0 ? 0 : seconds);
	payload.SetString("map", g_sMap);
	bool ok = Players_SerializeSessionPayload(payload);
	Store_Begin();
	if (ok)
	{
		Outbox_Insert(steamid, sessionId, "session.end", "session", s_SessionPayload, 1, occurredAt, false);
	}
	DBStatement stmt = Store_Prepare("DELETE FROM sessions WHERE steamid = ? AND session_id = ?");
	if (stmt != null)
	{
		SQL_BindParamString(stmt, 0, steamid, false);
		SQL_BindParamString(stmt, 1, sessionId, false);
		Store_Exec(stmt);
		delete stmt;
	}
	Store_Commit();
	g_bFlushRequested = true;
}

/**
 * 120 s after a map start: players who did not come back from the map change
 * get session.end {reason:"mapchange-timeout"}. occurredAt is "now" (not
 * map_end_at) so the per-install monotonic clock rule (§5.1) always holds.
 */
void Players_EndMapChangeTimeouts()
{
	Players_EndSessionsWhere("map_end_at > 0", "mapchange-timeout");
}

/**
 * Housekeeping backstop: a session parked by a map-change disconnect whose
 * player never came back ends after MAP_CHANGE_STALE_S even when no map
 * started since (a misclassified real drop, a stuck changelevel).
 */
#define MAP_CHANGE_STALE_S 300
void Players_EndStaleMapChanges()
{
	char where[64];
	Format(where, sizeof(where), "map_end_at > 0 AND map_end_at < %d", TitanAPI_NowInternal() - MAP_CHANGE_STALE_S);
	Players_EndSessionsWhere(where, "mapchange-timeout");
}

/** Plugin (re)load: sessions of players no longer connected end with reason "reload". */
void Players_CloseStaleSessions()
{
	Players_EndSessionsWhere("1 = 1", "reload");
}

static void Players_EndSessionsWhere(const char[] where, const char[] reason)
{
	char sql[160];
	Format(sql, sizeof(sql), "SELECT steamid, session_id, started_at, map_end_at FROM sessions WHERE %s", where);
	DBStatement stmt = Store_Prepare(sql);
	if (stmt == null)
	{
		return;
	}
	ArrayList ids = new ArrayList(ByteCountToCells(STEAMID_LEN));
	ArrayList sessions = new ArrayList(ByteCountToCells(EVENT_ID_LEN));
	ArrayList seconds = new ArrayList();
	if (Store_Exec(stmt))
	{
		char steamid[STEAMID_LEN], session[EVENT_ID_LEN];
		while (SQL_FetchRow(stmt))
		{
			SQL_FetchString(stmt, 0, steamid, sizeof(steamid));
			SQL_FetchString(stmt, 1, session, sizeof(session));
			int started = SQL_FetchInt(stmt, 2);
			int ended = SQL_FetchInt(stmt, 3);
			int client = Players_FindBySteamId(steamid);
			if (client != 0 && StrEqual(g_sSessionId[client], session))
			{
				continue; // still (or again) connected with this session
			}
			ids.PushString(steamid);
			sessions.PushString(session);
			seconds.Push((ended > 0 ? ended : TitanAPI_NowInternal()) - started);
		}
	}
	delete stmt;
	char steamid[STEAMID_LEN], session[EVENT_ID_LEN];
	int now = TitanAPI_NowInternal();
	for (int i = 0; i < ids.Length; i++)
	{
		ids.GetString(i, steamid, sizeof(steamid));
		sessions.GetString(i, session, sizeof(session));
		Players_EmitSessionEnd(steamid, session, reason, seconds.Get(i), now);
	}
	delete ids;
	delete sessions;
	delete seconds;
}

/** Late load: re-attach every in-game human to its session row, then end the rest. */
void Players_LateLoad()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsHumanClient(client) && IsClientAuthorized(client))
		{
			Players_OnAuthorized(client);
		}
	}
	Players_CloseStaleSessions();
}
