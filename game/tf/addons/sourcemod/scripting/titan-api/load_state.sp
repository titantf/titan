// titan-api: each player's account load state (#333). Loaded (live data),
// loading (the first fetch is on its way; the saved copy may show meanwhile)
// or failed (the fetch failed before live data arrived; fetch_retry.sp asks
// again within seconds, after an outage the breaker recovery does).
// TitanAPI_OnPlayerLoadFailed fires once per failure, only for a client in
// game (like TitanAPI_OnPlayerLoaded). TitanAPI_RetryPlayerLoad sends one more
// snapshot GET for a failed player, at most one per player every
// LOAD_RETRY_COOLDOWN s, one per server every LOAD_RETRY_SPACING s, and none
// while the breaker is open, so the button cannot hammer the API.

/** A player's manual retries are at least this many seconds apart. */
#define LOAD_RETRY_COOLDOWN 30
/** Manual retries of every player together are at least this many seconds apart. */
#define LOAD_RETRY_SPACING 2

/** GetTime() when the player's load failed; 0 while it has not. */
static int s_iFailedAt[MAXPLAYERS + 1];
/** A failure seen during signon: the forward fires one frame after OnClientPutInServer. */
static bool s_bFailedPending[MAXPLAYERS + 1];
/** GetTime() of the player's last manual retry. */
static int s_iRetryAt[MAXPLAYERS + 1];
/** GetTime() of the last manual retry of anyone. */
static int s_iRetryAnyAt;
static GlobalForward s_fwdLoadFailed;

void LoadState_Init()
{
	s_fwdLoadFailed = new GlobalForward("TitanAPI_OnPlayerLoadFailed", ET_Ignore, Param_Cell, Param_Cell);
}

void LoadState_RegisterNatives()
{
	CreateNative("TitanAPI_GetPlayerLoadState", Native_GetPlayerLoadState);
	CreateNative("TitanAPI_RetryPlayerLoad", Native_RetryPlayerLoad);
}

/** Fresh state for a connecting client. */
void LoadState_Reset(int client)
{
	s_iFailedAt[client] = 0;
	s_bFailedPending[client] = false;
	s_iRetryAt[client] = 0;
}

static bool LoadState_IsLive(int client)
{
	return g_bLoaded[client] && !g_bFromCache[client];
}

TitanLoadState LoadState_Get(int client)
{
	if (!Players_HasSession(client))
	{
		return TitanLoad_None;
	}
	if (LoadState_IsLive(client))
	{
		return TitanLoad_Loaded;
	}
	return s_iFailedAt[client] > 0 ? TitanLoad_Failed : TitanLoad_Loading;
}

/** A snapshot answer carried live data: any failure is over. */
void LoadState_OnLive(int client)
{
	s_iFailedAt[client] = 0;
	s_bFailedPending[client] = false;
}

/**
 * A snapshot fetch failed or could not be sent. Counts only before live data
 * arrived (a later refresh failing keeps the live data) and is announced once.
 */
void LoadState_OnFetchFailed(int client)
{
	if (!Players_HasSession(client) || LoadState_IsLive(client) || s_iFailedAt[client] > 0)
	{
		return;
	}
	s_iFailedAt[client] = GetTime();
	if (!IsClientInGame(client))
	{
		s_bFailedPending[client] = true;
		return;
	}
	LoadState_FireFailed(client);
}

static void LoadState_FireFailed(int client)
{
	s_bFailedPending[client] = false;
	Call_StartForward(s_fwdLoadFailed);
	Call_PushCell(client);
	Call_PushCell(g_bLoaded[client] && g_bFromCache[client]);
	Call_Finish();
}

/** OnClientPutInServer: fire a parked failure on the next frame (after the parked load). */
void LoadState_OnPutInServer(int client)
{
	if (s_bFailedPending[client])
	{
		RequestFrame(Frame_FireParkedLoadFailed, GetClientUserId(client));
	}
}

public void Frame_FireParkedLoadFailed(any userid)
{
	int client = GetClientOfUserId(userid);
	if (client <= 0 || !s_bFailedPending[client] || !IsClientInGame(client)
		|| LoadState_Get(client) != TitanLoad_Failed)
	{
		return;
	}
	LoadState_FireFailed(client);
}

/** One more full snapshot GET for a failed player, rate limited (see the file header). */
TitanLoadRetry LoadState_Retry(int client, int &wait)
{
	wait = 0;
	TitanLoadState state = LoadState_Get(client);
	if (state == TitanLoad_None || !Config_IsUsable())
	{
		return TitanRetry_Unavailable;
	}
	if (state == TitanLoad_Loaded)
	{
		return TitanRetry_Loaded;
	}
	if (state == TitanLoad_Loading || g_bSnapshotInFlight[client])
	{
		return TitanRetry_InFlight;
	}
	int now = GetTime();
	if (g_State == TitanApi_Degraded)
	{
		// The breaker is open: recovery refetches every player by itself.
		wait = g_iCooldownUntil > now ? g_iCooldownUntil - now : 0;
		return TitanRetry_Offline;
	}
	int mine = s_iRetryAt[client] + LOAD_RETRY_COOLDOWN - now;
	int anyone = s_iRetryAnyAt + LOAD_RETRY_SPACING - now;
	wait = mine > anyone ? mine : anyone;
	if (wait > 0)
	{
		return TitanRetry_Wait;
	}
	wait = 0;
	s_iRetryAt[client] = now;
	s_iRetryAnyAt = now;
	// Loading again: the next failure is announced again.
	s_iFailedAt[client] = 0;
	// One GET per press: a 404 fails at once instead of starting the 5 s retry chain.
	g_iSnapshotRetries[client] = SNAPSHOT_RETRIES;
	Players_FetchSnapshot(client, "");
	return TitanRetry_Started;
}

public any Native_GetPlayerLoadState(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client <= 0 || client > MaxClients)
	{
		return TitanLoad_None;
	}
	return LoadState_Get(client);
}

public any Native_RetryPlayerLoad(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	int wait = 0;
	TitanLoadRetry result = TitanRetry_Unavailable;
	if (IsHumanClient(client))
	{
		result = LoadState_Retry(client, wait);
	}
	SetNativeCellRef(2, wait);
	return result;
}
