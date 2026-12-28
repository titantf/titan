// titan-api: UUIDv4, clock, client checks (grammars, text and backoff are in pure.sp).

/** RFC 4122 version 4 UUID from GetURandomInt (lower-case, 36 chars). */
void UUIDv4(char[] buffer, int maxlen)
{
	int b[16];
	for (int i = 0; i < 16; i++)
	{
		b[i] = GetURandomInt() & 0xFF;
	}
	b[6] = (b[6] & 0x0F) | 0x40; // version 4
	b[8] = (b[8] & 0x3F) | 0x80; // variant 10xx
	Format(buffer, maxlen,
		"%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
		b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
		b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]);
}

/** '<installId>:<seq>' */
void MakeEventId(int seq, char[] buffer, int maxlen)
{
	Format(buffer, maxlen, "%s:%d", g_sInstallId, seq);
}

/** seq of an event id of THIS install, 0 when it is not ours. */
int SeqFromEventId(const char[] id)
{
	return SeqFromEventIdOf(g_sInstallId, id);
}

/* --------------------------------- clock ---------------------------------- */

/** max(clock_last, GetTime() + offset): server-synced and never going backwards. */
int TitanAPI_NowInternal()
{
	int now = GetTime() + g_iClockOffset;
	if (now < g_iClockLast)
	{
		now = g_iClockLast;
	}
	g_iClockLast = now;
	return now;
}

/** The monotonic clock may run at most this far ahead of the server (= LIMITS.maxFutureSkewSeconds). */
#define CLOCK_MAX_AHEAD 120

/**
 * Re-sync from a response's serverTime: forward corrections at once, small
 * backward ones absorbed by the monotonic clock. A clock_last that a host
 * clock step pushed beyond the server's skew limit is pulled back (it would
 * otherwise freeze event time, stall retries and stamp immediate actions in
 * the future), and never-sent rows stamped in that future are fixed.
 */
void Clock_Sync(int serverTime)
{
	if (serverTime <= 0)
	{
		return;
	}
	g_iClockOffset = serverTime - GetTime();
	if (g_iClockLast > serverTime + CLOCK_MAX_AHEAD)
	{
		LogError("%s local clock was %d s ahead of the server (host clock step?): reset", PLUGIN_TAG, g_iClockLast - serverTime);
		g_iClockLast = serverTime;
		Clock_Save();
		Outbox_RestampFuture(serverTime, CLOCK_MAX_AHEAD);
		Counters_ClampSchedules(serverTime);
	}
}

static int s_iClockAlive;

/** When the plugin last saved its clock before this load: the last moment the run before it is known to have been alive (at most 5 s early). */
int Clock_LastAlive()
{
	return s_iClockAlive;
}

void Clock_Load()
{
	char value[32];
	if (Store_KvGet("clock_offset", value, sizeof(value)))
	{
		g_iClockOffset = StringToInt(value);
	}
	if (Store_KvGet("clock_last", value, sizeof(value)))
	{
		g_iClockLast = StringToInt(value);
	}
	// A persisted value far ahead of the (offset-corrected) wall clock is a
	// ratchet left by a clock step: ignore it.
	int wall = GetTime() + g_iClockOffset;
	if (g_iClockLast > wall + CLOCK_MAX_AHEAD)
	{
		LogError("%s persisted clock_last was %d s ahead: ignored", PLUGIN_TAG, g_iClockLast - wall);
		g_iClockLast = wall;
	}
	s_iClockAlive = g_iClockLast;
}

static bool s_bClockSaved;
static int s_iSavedOffset;
static int s_iSavedLast;

/** Writes only the values that changed since the last save that committed (`force`: both). */
void Clock_Save(bool force = false)
{
	char value[32];
	bool ok = true;
	if (force || !s_bClockSaved || g_iClockOffset != s_iSavedOffset)
	{
		IntToString(g_iClockOffset, value, sizeof(value));
		ok = Store_KvSet("clock_offset", value);
	}
	if (force || !s_bClockSaved || g_iClockLast != s_iSavedLast)
	{
		IntToString(g_iClockLast, value, sizeof(value));
		ok = Store_KvSet("clock_last", value) && ok;
	}
	s_bClockSaved = ok;
	s_iSavedOffset = g_iClockOffset;
	s_iSavedLast = g_iClockLast;
}

/** The transaction that carried the last Clock_Save failed: the next one writes both values. */
void Clock_Unsaved()
{
	s_bClockSaved = false;
}

/** A player with an account. Not the farm target of the Idle server (#1950): it gets no session and earns nothing. */
bool IsHumanClient(int client)
{
	return client > 0 && client <= MaxClients && IsClientConnected(client)
		&& !IsFakeClient(client) && !IsClientSourceTV(client) && !IsClientReplay(client) && !TitanFarmTarget_Is(client);
}

/** Only read HTTPResponse.Data when the body is JSON (a proxy error page raises a native error, §4.7). */
bool IsJsonResponse(HTTPResponse response)
{
	char contentType[96];
	return response.GetHeader("Content-Type", contentType, sizeof(contentType))
		&& StrContains(contentType, "json", false) != -1;
}
