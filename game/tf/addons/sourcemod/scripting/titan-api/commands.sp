// titan-api: root-only admin commands (§4.6). Never print the token.

static int g_iSelftestExpected;
static int g_iSelftestApplied;
static int g_iSelftestResults;
static int g_iSelftestOutOfOrder;
static int g_iSelftestLast;
static int g_iSelftestStarted;
static int g_iSelftestUserId;

void Commands_Register()
{
	RegAdminCmd("sm_titanapi_status", Command_Status, ADMFLAG_RCON, "Titan API state, outbox depth, breaker timers.");
	RegAdminCmd("sm_titanapi_flush", Command_Flush, ADMFLAG_RCON, "Flush counters and the outbox now.");
	RegAdminCmd("sm_titanapi_reload", Command_Reload, ADMFLAG_RCON, "Re-read configs/titan/api.cfg and probe.");
	RegAdminCmd("sm_titanapi_selftest", Command_Selftest, ADMFLAG_RCON, "Emit debug.echo events (dev servers) and check ordering.");
}

static void StateName(TitanApiState state, char[] out, int maxlen)
{
	switch (state)
	{
		case TitanApi_Online: strcopy(out, maxlen, "online");
		case TitanApi_Degraded: strcopy(out, maxlen, "degraded");
		case TitanApi_Misconfigured: strcopy(out, maxlen, "misconfigured");
		default: strcopy(out, maxlen, "starting");
	}
}

public Action Command_Status(int client, int args)
{
	char state[24], fingerprint[16];
	StateName(g_State, state, sizeof(state));
	Config_TokenFingerprint(fingerprint, sizeof(fingerprint));
	int now = TitanAPI_NowInternal();
	int oldest = Store_QueryInt("SELECT IFNULL(MIN(occurred_at), 0) FROM outbox");
	int backoff = Store_QueryIntBySeq("SELECT COUNT(*) FROM player_chain WHERE next_try_at > ?", now);
	int dead = Store_QueryInt("SELECT COUNT(*) FROM dead_letter");
	Outbox_RefreshCount();
	ReplyToCommand(client, "%s state=%s%s%s install=%s boot=%s database=%s", PLUGIN_TAG, state,
		g_State == TitanApi_Misconfigured ? " reason=" : "", g_State == TitanApi_Misconfigured ? g_sMisconfigured : "",
		g_sInstallId, g_sBootId, Wal_IsAlone() ? "alone" : "shared");
	ReplyToCommand(client, "%s base_url=%s token_sha256=%s… timeout=%ds", PLUGIN_TAG, g_sBaseUrl, fingerprint, g_iTimeout);
	ReplyToCommand(client, "%s outbox=%d oldest=%ds chains_in_backoff=%d dead_letters=%d max_batch=%d in_flight=%d press_lane=%d",
		PLUGIN_TAG, g_iOutboxCount, oldest > 0 ? now - oldest : 0, backoff, dead, g_iMaxBatch,
		Lanes_InFlight(LANE_MAIN) + Lanes_InFlight(LANE_PRESS), g_bPressLane);
	ReplyToCommand(client, "%s failures=%d cooldown=%ds next_probe_in=%ds last_error=%s clock_offset=%d",
		PLUGIN_TAG, g_iFailures, g_iCooldown, g_iCooldownUntil > GetTime() ? g_iCooldownUntil - GetTime() : 0,
		g_sLastError, g_iClockOffset);
	return Plugin_Handled;
}

public Action Command_Flush(int client, int args)
{
	Counters_FlushAll(false);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Players_HasSession(i))
		{
			Players_FlushSettings(i);
		}
	}
	Sync_TryFlush(true);
	ReplyToCommand(client, "%s flush requested (%d rows queued)", PLUGIN_TAG, g_iOutboxCount);
	return Plugin_Handled;
}

public Action Command_Reload(int client, int args)
{
	g_State = TitanApi_Starting;
	Config_Load();
	g_iFailures = 0;
	g_iCooldown = BREAKER_COOLDOWN_MIN;
	Sync_Probe();
	ReplyToCommand(client, "%s configuration reloaded; probing", PLUGIN_TAG);
	return Plugin_Handled;
}

/**
 * Emits N debug.echo events (accepted by `dev` servers only) for the caller and
 * checks that every one is applied once, in seq order. Compare `sm_dump_handles`
 * before and after for the handle-leak check (§4.6).
 */
public Action Command_Selftest(int client, int args)
{
	if (!Players_HasSession(client))
	{
		ReplyToCommand(client, "%s run it in game (needs your session)", PLUGIN_TAG);
		return Plugin_Handled;
	}
	int count = 1000;
	if (args >= 1)
	{
		char arg[16];
		GetCmdArg(1, arg, sizeof(arg));
		count = StringToInt(arg);
		if (count < 1 || count > 5000)
		{
			count = 1000;
		}
	}
	g_iSelftestExpected = count;
	g_iSelftestApplied = 0;
	g_iSelftestResults = 0;
	g_iSelftestOutOfOrder = 0;
	g_iSelftestLast = 0;
	g_iSelftestStarted = GetTime();
	g_iSelftestUserId = GetClientUserId(client);
	for (int i = 1; i <= count; i++)
	{
		JSONObject payload = new JSONObject();
		payload.SetInt("n", i);
		payload.SetString("data", "selftest");
		Selftest_Emit(client, payload, i);
		delete payload;
	}
	Counters_Add(client, "debug:selftest", count);
	Counters_Flush(client, true);
	ReplyToCommand(client, "%s selftest: %d debug.echo events queued; results follow in chat", PLUGIN_TAG, count);
	return Plugin_Handled;
}

static void Selftest_Emit(int client, JSONObject payload, int n)
{
	char unused[4];
	Outbox_Emit(client, "debug.echo", payload, TitanEmit_Default, unused, 0, GetMyHandle(), Selftest_OnResult, n);
}

public void Selftest_OnResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any n)
{
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
	{
		g_iSelftestApplied++;
	}
	if (n < g_iSelftestLast)
	{
		g_iSelftestOutOfOrder++;
	}
	g_iSelftestLast = n;
	g_iSelftestResults++;
	if (g_iSelftestResults == g_iSelftestExpected)
	{
		int client = GetClientOfUserId(g_iSelftestUserId);
		if (client > 0)
		{
			PrintToChat(client, "%s selftest: %d/%d applied, %d out of order, %ds (last code: %s)", PLUGIN_TAG,
				g_iSelftestApplied, g_iSelftestExpected, g_iSelftestOutOfOrder, GetTime() - g_iSelftestStarted, code);
		}
	}
}
