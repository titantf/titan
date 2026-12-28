// titan-admin: a live answer that is late or missing at the join (#4174,
// docs/game/STAFF-SYNC.md): the reason in words for roles.sp and bans.sp, and
// the wait for late staff rights. bans.sp has its own retry.

/** A live answer still missing this long after the admin check began is a failure. */
#define ROLES_LATE_SECONDS 120
#define ROLES_LATE_LOOK_SECONDS 5.0
/** Every how many looks the section is asked for again (30 s). */
#define ROLES_LATE_ASK_LOOKS 6
/** The API's word for a private section of a player whose session it does not know. */
#define SECTION_NOT_PRESENT "NOT_PRESENT"

/**
 * Why there is no live answer (bans.sp asks too): the section's error stub
 * when it has one, else what titan-api's breaker says about the API.
 */
void Bans_SkipReason(const char[] error, char[] reason, int maxlen)
{
	bool noSession = StrEqual(error, SECTION_NOT_PRESENT);
	if (noSession && TitanAPI_GetState() == TitanApi_Online)
	{
		strcopy(reason, maxlen, "the API does not know the player's session yet");
		return;
	}
	if (error[0] != '\0' && !noSession)
	{
		strcopy(reason, maxlen, error);
		return;
	}
	switch (TitanAPI_GetState())
	{
		case TitanApi_Degraded: strcopy(reason, maxlen, "API unreachable (timeout or 5xx)");
		case TitanApi_Misconfigured: strcopy(reason, maxlen, "API refused the server (401/403)");
		case TitanApi_Starting: strcopy(reason, maxlen, "API not answered yet");
		default: strcopy(reason, maxlen, "section missing");
	}
}

/**
 * True when the `roles` section is a live answer, or the saved copy still shows
 * and the live one is on its way. Else `reason` says why there is none.
 */
static bool Roles_IsLive(int client, char[] reason, int maxlen)
{
	char error[64];
	JSONObject section = view_as<JSONObject>(TitanAPI_GetJSON(client, "roles"));
	if (section != null)
	{
		bool live = !section.HasKey("error");
		if (!live)
		{
			section.GetString("error", error, sizeof(error));
		}
		delete section;
		if (live)
		{
			return true;
		}
	}
	else if (TitanAPI_GetState() == TitanApi_Online && TitanAPI_IsPlayerFromCache(client))
	{
		return true;
	}
	Bans_SkipReason(error, reason, maxlen);
	return false;
}

/** The player joins now. No live `roles` section: wait for a late one while the API is online, else tell staff. */
void Roles_CheckLive(int client)
{
	char reason[128];
	if (g_bRolesSkipLogged[client] || g_bRolesLate[client] || Bans_Restricted(client)
		|| Roles_IsLive(client, reason, sizeof(reason)))
	{
		return;
	}
	if (TitanAPI_GetState() != TitanApi_Online)
	{
		Roles_Skip(client, reason);
		return;
	}
	g_bRolesLate[client] = true;
	g_iRolesLateLooks[client] = 0;
	CreateTimer(ROLES_LATE_LOOK_SECONDS, Timer_RolesLate, GetClientUserId(client), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** Look for the late live answer (its flags are applied by the section update), ask again, give up after ROLES_LATE_SECONDS. */
public Action Timer_RolesLate(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !g_bRolesLate[client] || !g_bApi)
	{
		return Plugin_Stop;
	}
	char reason[128];
	int waited = RoundToFloor(GetEngineTime() - g_flRolesSince[client]);
	if (Roles_IsLive(client, reason, sizeof(reason)))
	{
		g_bRolesLate[client] = false;
		LogMessage("roles check: the live answer for %L came late, within %d s of the join", client, waited);
		return Plugin_Stop;
	}
	if (waited >= ROLES_LATE_SECONDS)
	{
		g_bRolesLate[client] = false;
		Format(reason, sizeof(reason), "%s, no live answer for %d s", reason, waited);
		Roles_Skip(client, reason);
		return Plugin_Stop;
	}
	if (++g_iRolesLateLooks[client] % ROLES_LATE_ASK_LOOKS == 0)
	{
		TitanAPI_RefreshPlayer(client, "roles");
	}
	return Plugin_Continue;
}

/** No live `roles` section: log it once with the reason and tell staff (cached flags stay). */
static void Roles_Skip(int client, char reason[128])
{
	StrCat(reason, sizeof(reason), Roles_Available(client) ? ", cached flags kept" : ", no cached flags");
	g_bRolesSkipLogged[client] = true;
	LogMessage("rolesCheckSkipped: %L joined without a live roles answer (%s)", client, reason);
	if (!Admin_CanEmit())
	{
		TitanStaffAlert_Send("rolesCheckSkipped", reason); // needs no `admin` capability (#3159)
		return;
	}
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	JSONObject payload = new JSONObject();
	payload.SetString("kind", "rolesCheckSkipped");
	payload.SetString("message", reason);
	payload.SetString("name", name);
	TitanAPI_Emit(client, TITAN_EV_ADMIN_LOG, payload, TITAN_EV_ADMIN_LOG_FLAGS);
	delete payload;
}
