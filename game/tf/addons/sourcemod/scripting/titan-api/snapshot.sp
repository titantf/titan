// titan-api: snapshot fetches (§7.1, §7.2). GET /players/:id/snapshot with
// ETag revalidation, the retry while session.start is not applied yet, the
// refetch of sections whose rev rose or that a hot patch touched while a GET
// was in flight, and the spread and safety-net refreshes. What a response
// holds is applied by snapshot_cache.sp.

#include <profiler>

/** Unpacking an answer happens inside one game frame; from this many ms on, the log says so (#2834). */
#define SNAPSHOT_SLOW_MS 50

/**
 * The live sections in memory (g_Sections) are one complete answer that came
 * with an ETag, so a 304 on it leaves nothing out (#1501).
 */
static bool s_bWhole[MAXPLAYERS + 1];

/** The kv key of the player's snapshot ETag. */
static void Players_EtagKey(const char[] steamid, char[] key, int maxlen)
{
	Format(key, maxlen, "etag:%s", steamid);
}

/** Append `item` to the comma-separated `list`. */
static void Players_AppendListItem(char[] list, int maxlen, const char[] item)
{
	if (list[0] != '\0')
	{
		StrCat(list, maxlen, ",");
	}
	StrCat(list, maxlen, item);
}

/**
 * GET /players/:id/snapshot. sections "" = all, with If-None-Match only when
 * the whole answer it names is still in memory: a 304 brings no live sections,
 * so after a load from the SQLite cache (or stubs from before the session)
 * nothing with a rule could count (#1501).
 */
void Players_FetchSnapshot(int client, const char[] sections)
{
	if (!Players_HasSession(client) || g_bSnapshotInFlight[client])
	{
		return;
	}
	if (!Config_IsUsable())
	{
		LoadState_OnFetchFailed(client);
		return;
	}
	char path[256], url[URL_LEN];
	Format(path, sizeof(path), "/players/%s/snapshot", g_sSteamId[client]);
	Config_Url(path, url, sizeof(url));
	HTTPRequest request = new HTTPRequest(url);
	Config_Authorize(request);
	request.Timeout = g_iTimeout;
	if (sections[0] != '\0')
	{
		request.AppendQueryParam("sections", "%s", sections);
	}
	else if (s_bWhole[client] && g_Sections[client] != null)
	{
		char key[48], etag[128];
		Players_EtagKey(g_sSteamId[client], key, sizeof(key));
		if (Store_KvGetEtag(key, etag, sizeof(etag)))
		{
			request.SetHeader("If-None-Match", "%s", etag);
		}
	}
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteString(g_sSteamId[client]);
	pack.WriteCell(sections[0] == '\0');
	g_bSnapshotInFlight[client] = true;
	request.Get(OnSnapshotResponse, pack);
}

public void OnSnapshotResponse(HTTPResponse response, any value, const char[] error)
{
	DataPack pack = view_as<DataPack>(value);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	char steamid[STEAMID_LEN];
	pack.ReadString(steamid, sizeof(steamid));
	bool full = pack.ReadCell();
	delete pack;
	if (client <= 0 || !StrEqual(g_sSteamId[client], steamid))
	{
		return; // player left; never touch another player's state
	}
	// Clear the in-flight flag FIRST, read Status before Data (§4.7).
	g_bSnapshotInFlight[client] = false;
	if (error[0] != '\0')
	{
		LoadState_OnFetchFailed(client);
		return; // network error: the rev poll retries
	}
	int status = view_as<int>(response.Status);
	if (status == 304)
	{
		if (!s_bWhole[client] || g_Sections[client] == null)
		{
			// Asked for before a map change freed the sections it confirms (the
			// userid stays the same): it proves nothing now, so ask for all (#1447).
			Players_FetchSnapshot(client, "");
			return;
		}
		LoadState_OnLive(client);
		Players_MarkLive(client);
		Players_FireSnapshotReady(client);
		Players_FetchQueued(client);
		return;
	}
	if (status == 404 && g_iSnapshotRetries[client] < SNAPSHOT_RETRIES)
	{
		// session.start not applied yet: the profile appears shortly.
		g_iSnapshotRetries[client]++;
		CreateTimer(SNAPSHOT_RETRY_SECONDS, Timer_RetrySnapshot, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
		return;
	}
	if (IsAuthFailure(response, status))
	{
		Sync_OnAuthFailure(status);
		LoadState_OnFetchFailed(client);
		return;
	}
	// Also a 404 after SNAPSHOT_RETRIES: session.start never got applied.
	if (status != 200 || !IsJsonResponse(response))
	{
		LoadState_OnFetchFailed(client);
		return;
	}
	Profiler clock = new Profiler();
	clock.Start();
	JSONObject data = view_as<JSONObject>(response.Data); // the JSON is read here, on the game's own thread
	if (data == null)
	{
		delete clock;
		LoadState_OnFetchFailed(client);
		return;
	}
	char etag[128];
	bool tagged = response.GetHeader("ETag", etag, sizeof(etag));
	if (full || g_Sections[client] == null)
	{
		s_bWhole[client] = full && tagged;
	}
	if (full && tagged)
	{
		char key[48];
		Players_EtagKey(steamid, key, sizeof(key));
		Store_KvSet(key, "", etag);
	}
	LoadState_OnLive(client);
	Players_ApplySnapshot(client, data, full);
	Players_LogSlowSnapshot(client, clock, full);
	g_iSnapshotRetries[client] = 0;
	Players_FetchQueued(client);
}

/**
 * Fetch what was asked for while the answered GET was in flight
 * (g_sHotWhileFetching). Kept for the next answer when a plugin already
 * started another GET from a forward of this one.
 */
static void Players_FetchQueued(int client)
{
	if (g_sHotWhileFetching[client][0] == '\0' || g_bSnapshotInFlight[client])
	{
		return;
	}
	char again[256];
	strcopy(again, sizeof(again), g_sHotWhileFetching[client]);
	g_sHotWhileFetching[client][0] = '\0';
	// "*": everything again (the session started meanwhile, or a full refresh was asked for).
	Players_FetchSnapshot(client, StrEqual(again, "*") ? "" : again);
}

/**
 * The player's session.start got applied: refetch the full snapshot. One
 * fetched before (OnClientAuthorized sends it at once) carries private
 * sections as NOT_PRESENT stubs and no ETag.
 */
void Players_OnSessionApplied(int client, const char[] eventId)
{
	if (!StrEqual(g_sSessionId[client], eventId))
	{
		return;
	}
	if (g_bSnapshotInFlight[client])
	{
		// Answered with the stubs or not: fetch every section again after it.
		strcopy(g_sHotWhileFetching[client], sizeof(g_sHotWhileFetching[]), "*");
		return;
	}
	Players_FetchSnapshot(client, "");
}

public Action Timer_RetrySnapshot(Handle timer, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0)
	{
		Players_FetchSnapshot(client, "");
	}
	return Plugin_Stop;
}

/**
 * A hot patch touched `section`, or a plugin asked for it (one name, "a,b" or
 * "*" for all): the snapshot GET in flight may hold older values, so refetch
 * the section once that GET is answered (nothing to do when no GET is in
 * flight or all sections follow).
 */
void Players_RefetchAfterInFlight(int client, const char[] section)
{
	if (!g_bSnapshotInFlight[client] || StrEqual(g_sHotWhileFetching[client], "*")
		|| StrContains(g_sHotWhileFetching[client], section) != -1)
	{
		return;
	}
	// A list that no longer fits would end in half a name, which the API refuses.
	if (StrEqual(section, "*")
		|| strlen(g_sHotWhileFetching[client]) + strlen(section) + 2 > sizeof(g_sHotWhileFetching[]))
	{
		strcopy(g_sHotWhileFetching[client], sizeof(g_sHotWhileFetching[]), "*");
		return;
	}
	Players_AppendListItem(g_sHotWhileFetching[client], sizeof(g_sHotWhileFetching[]), section);
}

/** Revs (batch response or players:revs): refetch every section whose rev is higher. */
void Players_ApplyRevs(const char[] steamid, JSONObject revs)
{
	int client = Players_FindBySteamId(steamid);
	if (client == 0 || g_Revs[client] == null)
	{
		return;
	}
	char section[64], rev[REV_LEN], cached[REV_LEN], wanted[512];
	wanted[0] = '\0';
	JSONObjectKeys keys = revs.Keys();
	while (keys.ReadKey(section, sizeof(section)))
	{
		revs.GetString(section, rev, sizeof(rev));
		cached[0] = '\0';
		g_Revs[client].GetString(section, cached, sizeof(cached));
		if (strcmp(rev, cached) > 0)
		{
			Players_AppendListItem(wanted, sizeof(wanted), section);
		}
	}
	delete keys;
	if (wanted[0] != '\0')
	{
		Players_FetchSnapshot(client, wanted);
	}
}

/* -------------------------------- refreshes --------------------------------- */

/** Breaker recovery: every connected player refetched at a random moment within `spread` s. */
void Players_RefreshAllSpread(int spread)
{
	int now = GetTime();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Players_HasSession(client))
		{
			g_iRefreshAt[client] = now + GetRandomInt(0, spread);
		}
	}
}

/** Sync tick: the spread refreshes that came due. */
void Players_RefreshDue(int now)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_iRefreshAt[client] > 0 && now >= g_iRefreshAt[client])
		{
			g_iRefreshAt[client] = 0;
			if (Players_HasSession(client))
			{
				Players_FetchSnapshot(client, "");
			}
		}
	}
}

/** Full refresh of every connected player (10 min safety net). */
void Players_RefreshAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Players_HasSession(client))
		{
			Players_FetchSnapshot(client, "");
		}
	}
}

/** Takes `clock`, which runs since the answer came. The line has no player in it: it is read next to the freeze lines. */
static void Players_LogSlowSnapshot(int client, Profiler clock, bool full)
{
	clock.Stop();
	int ms = RoundToNearest(clock.Time * 1000.0);
	delete clock;
	if (ms >= SNAPSHOT_SLOW_MS)
	{
		LogMessage("%s a player's data took %d ms to unpack (%s, %d values held)", PLUGIN_TAG, ms,
			full ? "everything" : "some sections", g_Flat[client] == null ? 0 : g_Flat[client].Size);
	}
}
