// titan-api: per-player state (§4.5) and the forwards that announce it
// (TitanAPI_OnPlayerLoaded, TitanAPI_OnPlayerSectionUpdated,
// TitanAPI_OnSnapshotReady). Sessions are in sessions.sp, snapshot fetches in
// snapshot.sp, the snapshot cache in snapshot_cache.sp, settings in
// settings.sp. Async callbacks carry the userid, never a client index.

bool Players_HasSession(int client)
{
	return client > 0 && client <= MaxClients && g_sSessionId[client][0] != '\0';
}

int Players_FindBySteamId(const char[] steamid)
{
	if (steamid[0] == '\0')
	{
		return 0;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_sSteamId[client][0] != '\0' && StrEqual(g_sSteamId[client], steamid))
		{
			return client;
		}
	}
	return 0;
}

/** Fresh per-player state for a connecting client (frees what a previous one left). */
void Players_InitState(int client)
{
	Players_Free(client);
	g_Flat[client] = new StringMap();
	g_Revs[client] = new StringMap();
	g_SettingsPatch[client] = new JSONObject();
	Counters_Init(client);
	g_bLoaded[client] = false;
	g_bFromCache[client] = false;
	g_bSnapshotInFlight[client] = false;
	g_iSnapshotRetries[client] = 0;
	g_sHotWhileFetching[client][0] = '\0';
	g_iRefreshAt[client] = 0;
	Missing_Reset(client);
	FetchRetry_Reset(client);
	g_iLoadedPending[client] = 0;
	LoadState_Reset(client);
	ClassPicks_Reset(client);
}

void Players_Free(int client)
{
	Players_FileForget(client);
	delete g_Flat[client];
	delete g_Revs[client];
	delete g_Sections[client];
	delete g_SettingsPatch[client];
	Counters_Free(client);
	Held_Reset(client);
	ContentOff_Reset(client);
	g_sSteamId[client][0] = '\0';
	g_sSessionId[client][0] = '\0';
	g_sDisconnectReason[client][0] = '\0';
	g_bLoaded[client] = false;
	g_bFromCache[client] = false;
	g_iSessionStart[client] = 0;
	g_iRefreshAt[client] = 0;
	Missing_Reset(client);
	FetchRetry_Reset(client);
	g_iLoadedPending[client] = 0;
}

/* ------------------------------ loaded forward ------------------------------ */

/**
 * TitanAPI_OnPlayerLoaded only fires for a client that is IN GAME. Data loads
 * at OnClientAuthorized (during signon, usually before OnClientPutInServer),
 * but dependents ignore not-in-game clients and reset their per-player state
 * in their own OnClientPutInServer — a load fired earlier was lost for the
 * whole connection. Earlier loads are parked and fired one frame after
 * OnClientPutInServer (after every plugin's reset); the live load supersedes
 * a parked cache load.
 */
void Players_FireLoaded(int client, bool fromCache)
{
	if (!IsClientInGame(client))
	{
		g_iLoadedPending[client] = fromCache ? 1 : 2;
		return;
	}
	g_iLoadedPending[client] = 0;
	Profiler clock = Slow_Start();
	Call_StartForward(g_fwdPlayerLoaded);
	Call_PushCell(client);
	Call_PushCell(fromCache);
	Call_Finish();
	Slow_LogTold(clock, fromCache ? "the load from the cache" : "the live load");
	delete clock;
	if (!fromCache)
	{
		Wait_ShowLate(client);
	}
}

/** OnClientPutInServer: fire a parked load on the next frame. */
void Players_OnPutInServer(int client)
{
	if (g_iLoadedPending[client] != 0)
	{
		RequestFrame(Frame_FireParkedLoad, GetClientUserId(client));
	}
}

public void Frame_FireParkedLoad(any userid)
{
	int client = GetClientOfUserId(userid);
	if (client <= 0 || g_iLoadedPending[client] == 0 || !IsClientInGame(client))
	{
		return;
	}
	Players_FireLoaded(client, g_iLoadedPending[client] == 1 && g_bFromCache[client]);
	Held_Tell(client);
}

/** The live data is confirmed (snapshot 304): fire the live load once, after a cache load or none. */
void Players_MarkLive(int client)
{
	if (g_bLoaded[client] && !g_bFromCache[client])
	{
		return;
	}
	g_bLoaded[client] = true;
	g_bFromCache[client] = false;
	Players_FireLoaded(client, false);
}

/* ------------------------------ data forwards ------------------------------ */

/** TitanAPI_OnPlayerSectionUpdated once per section name in `sections`. */
void Players_FireSectionsUpdated(int client, ArrayList sections)
{
	char section[64];
	Profiler clock = Slow_Start();
	for (int i = 0; i < sections.Length; i++)
	{
		sections.GetString(i, section, sizeof(section));
		Call_StartForward(g_fwdSectionUpdated);
		Call_PushCell(client);
		Call_PushString(section);
		Call_Finish();
		Slow_LogTold(clock, section);
	}
	delete clock;
}

/** TitanAPI_OnSnapshotReady with the live sections, when there are any. */
void Players_FireSnapshotReady(int client)
{
	if (g_Sections[client] == null)
	{
		return;
	}
	Call_StartForward(g_fwdSnapshotReady);
	Call_PushCell(client);
	Call_PushCell(g_Sections[client]);
	Call_Finish();
}
