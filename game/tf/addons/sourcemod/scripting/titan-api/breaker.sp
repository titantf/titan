// titan-api: circuit breaker (§4.4): failures, cool-down, half-open probe (GET /ping), token errors.

/* -------------------------------- breaker ---------------------------------- */

/** HTTP timeout of the next batch or probe. */
int Sync_Timeout()
{
	return Wait_Any() && g_iTimeout > URGENT_TIMEOUT_SECONDS ? URGENT_TIMEOUT_SECONDS : g_iTimeout;
}

void Sync_Success()
{
	g_iFailures = 0;
	g_iCooldown = BREAKER_COOLDOWN_MIN;
	g_sLastError[0] = '\0';
	if (g_State != TitanApi_Online)
	{
		SetApiState(TitanApi_Online);
		// Recovery: flush + refresh of every connected player (ETag), the
		// refreshes spread over RECOVERY_REFRESH_SPREAD s so a fleet that
		// recovers together does not refetch every snapshot in one burst.
		g_bFlushRequested = true;
		Players_RefreshAllSpread(RECOVERY_REFRESH_SPREAD);
		Missing_Spread(RECOVERY_REFRESH_SPREAD);
		g_iNextBootstrap = GetTime() + GetRandomInt(0, 10);
	}
}

/** Next half-open probe: the cool-down with full jitter in its upper half (no fleet lockstep). */
int Sync_CooldownDeadline(int cooldown)
{
	int half = cooldown / 2;
	return GetTime() + half + GetRandomInt(0, cooldown - half);
}

/** A player is waiting: probe again within WAIT_PROBE_SECONDS instead of the whole cool-down. */
static void Sync_HurryProbe()
{
	if (Wait_Any() && g_iCooldownUntil > GetTime() + WAIT_PROBE_SECONDS)
	{
		g_iCooldownUntil = GetTime() + GetRandomInt(2, WAIT_PROBE_SECONDS);
	}
}

/** `weight`: BREAKER_TIMEOUT_WEIGHT for a request that hung to its timeout. */
void Sync_Failure(const char[] reason, int weight = 1)
{
	strcopy(g_sLastError, sizeof(g_sLastError), reason);
	g_iFailures += weight;
	if (g_State == TitanApi_Misconfigured)
	{
		return;
	}
	if (g_State == TitanApi_Starting || (g_State == TitanApi_Online && g_iFailures >= BREAKER_FAILURES))
	{
		g_iCooldownUntil = Sync_CooldownDeadline(g_iCooldown);
		Sync_HurryProbe();
		SetApiState(TitanApi_Degraded, reason);
	}
}

/** The request a player's action waits for hangs long enough not to count on it (FailIfOffline). */
bool Sync_LaneStalled()
{
	int lane = g_bPressLane ? LANE_PRESS : LANE_MAIN;
	return g_bInFlight[lane] && GetTime() - g_iInFlightSince[lane] >= LANE_STALL_SECONDS;
}

/**
 * Whether a response means the TOKEN is unusable: 401, or a 403 whose
 * error.code is one of the auth middleware's (SUSPENDED, HTTPS_REQUIRED).
 * Any other 403 (FORBIDDEN_CAPABILITY, NOT_PRESENT, ROLE …) is an ordinary
 * answer for the caller and never trips the breaker.
 */
bool IsAuthFailure(HTTPResponse response, int status)
{
	if (status == 401)
	{
		return true;
	}
	if (status != 403 || !IsJsonResponse(response))
	{
		return false;
	}
	JSONObject data = view_as<JSONObject>(response.Data);
	if (data == null)
	{
		return false;
	}
	char code[CODE_LEN];
	code[0] = '\0';
	JSONObject err = data.HasKey("error") ? view_as<JSONObject>(data.Get("error")) : null;
	if (err != null)
	{
		if (err.HasKey("code"))
		{
			err.GetString("code", code, sizeof(code));
		}
		delete err;
	}
	return StrEqual(code, "SUSPENDED") || StrEqual(code, "HTTPS_REQUIRED");
}

/** 401/403: the token is wrong or suspended. Probed every 60 s, or at once by sm_titanapi_reload. */
void Sync_OnAuthFailure(int status)
{
	char reason[64];
	Format(reason, sizeof(reason), "HTTP %d: token rejected or server suspended", status);
	strcopy(g_sLastError, sizeof(g_sLastError), reason);
	g_iNextMisconfiguredProbe = GetTime() + MISCONFIGURED_PROBE_SECONDS;
	SetApiState(TitanApi_Misconfigured, reason);
}

/** Half-open probe: GET /ping. */
void Sync_Probe()
{
	if (g_bProbing || g_sBaseUrl[0] == '\0' || g_sToken[0] == '\0')
	{
		return;
	}
	char url[URL_LEN];
	Config_Url("/ping", url, sizeof(url));
	HTTPRequest request = new HTTPRequest(url);
	Config_Authorize(request);
	request.Timeout = Sync_Timeout();
	// The answer carries this install's seqFloor (§5.6, seq rewind).
	request.AppendQueryParam("installId", "%s", g_sInstallId);
	g_bProbing = true;
	request.Get(OnPingResponse);
}

public void OnPingResponse(HTTPResponse response, any value, const char[] error)
{
	g_bProbing = false;
	if (error[0] != '\0')
	{
		Sync_ProbeFailed(error);
		return;
	}
	int status = view_as<int>(response.Status);
	if (status == 200)
	{
		JSONObject data = IsJsonResponse(response) ? view_as<JSONObject>(response.Data) : null;
		if (data != null && data.HasKey("serverTime"))
		{
			Clock_Sync(data.GetInt("serverTime"));
		}
		if (data != null && data.HasKey("seqFloor"))
		{
			Store_RaiseSeqFloor(data.GetInt("seqFloor"));
		}
		Sync_Success();
		return;
	}
	if (IsAuthFailure(response, status))
	{
		Sync_OnAuthFailure(status);
		return;
	}
	char reason[32];
	Format(reason, sizeof(reason), "ping HTTP %d", status);
	Sync_ProbeFailed(reason, RetryAfterSeconds(response));
}

static void Sync_ProbeFailed(const char[] reason, int retryAfter = 0)
{
	strcopy(g_sLastError, sizeof(g_sLastError), reason);
	if (g_State == TitanApi_Misconfigured)
	{
		return;
	}
	if (g_State == TitanApi_Degraded)
	{
		g_iCooldown *= 2;
		if (g_iCooldown > BREAKER_COOLDOWN_MAX)
		{
			g_iCooldown = BREAKER_COOLDOWN_MAX;
		}
	}
	g_iCooldownUntil = Sync_CooldownDeadline(g_iCooldown);
	Sync_HurryProbe();
	// The server's Retry-After (overload, maintenance) wins when later.
	if (retryAfter > 0 && GetTime() + retryAfter > g_iCooldownUntil)
	{
		g_iCooldownUntil = GetTime() + (retryAfter < BREAKER_COOLDOWN_MAX * 5 ? retryAfter : BREAKER_COOLDOWN_MAX * 5);
	}
	SetApiState(TitanApi_Degraded, reason);
}
