// titan-server: reserved slots (titantf/titan#1479). The last free slots of a
// server are for Titan+ members and staff: a player without either who takes one is told why and disconnected
// before they play. Members and staff on the server fill these slots first (#3457).
//
// - Only the player who is joining is ever refused. Everyone let in once stays
//   for their whole connection, also across map changes (the user id is kept).
// - Bots, MvM robots and SourceTV are not players: only humans count.
// - Fail open: a player whose website role is unknown (API down) stays. The
//   saved copy of a role does not count, it can be older than their Titan+:
//   while the live answer is on its way the check waits a few seconds for it. First check: while the map loads.
//
// SourceMod's own reservedslots plugin stays at sm_reserved_slots 0: it counts
// MvM robots as players and checks everyone again after a map change.

/** Longest wait for the live role of a joining player; then they stay. */
#define RESERVED_WAIT_SECONDS 6.0

ConVar g_cvReserved;        // titan_reserved_slots
ConVar g_cvReservedMvM;     // titan_reserved_slots_mvm

/** User id of the player let in on this client slot (0 = nobody yet). */
static int s_iAdmitted[MAXPLAYERS + 1];
/** Engine time the wait for the live role began. */
static float s_flWaitSince[MAXPLAYERS + 1];

void Reserved_Init()
{
	g_cvReserved = CreateConVar("titan_reserved_slots", "2", "Last free slots kept for Titan+ members and staff (0 = off).", _, true, 0.0, true, 16.0);
	g_cvReservedMvM = CreateConVar("titan_reserved_slots_mvm", "1", "The same on MvM, out of the slots for people (0 = off).", _, true, 0.0, true, 5.0);
	// Loaded while people play (plugin update): they are all in already.
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientConnected(client) && !IsFakeClient(client))
		{
			Reserved_Admit(client);
		}
	}
}

void Reserved_OnMapStart()
{
	// After the configs and the MvM game rules.
	CreateTimer(5.0, Timer_ReservedReport, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_ReservedReport(Handle timer)
{
	LogMessage("Reserved slots: %d of %d for Titan+ and staff (#1479), %d still kept with %d of them here (#3457)",
		Reserved_Slots(), Reserved_Capacity(), Reserved_Kept(), Reserved_CountMembers());
	return Plugin_Stop;
}

static bool Reserved_IsMvM()
{
	return Server_IsPlayingMvM() || Server_MapContains("mvm_");
}

/** People who fit on the server: the engine's own limit on MvM, else every slot but SourceTV's. */
static int Reserved_Capacity()
{
	if (Reserved_IsMvM())
	{
		ConVar limit = FindConVar("tf_mvm_max_connected_players");
		if (limit != null && limit.IntValue > 0 && limit.IntValue < MaxClients)
		{
			return limit.IntValue;
		}
	}
	return MaxClients - Server_CountSourceTV();
}

/** Slots for Titan+ and staff by the setting; never all of them. How many of them are free to keep: Reserved_Kept. */
static int Reserved_Slots()
{
	int wanted = Reserved_IsMvM() ? g_cvReservedMvM.IntValue : g_cvReserved.IntValue;
	int most = Reserved_Capacity() - 1;
	return wanted < most ? wanted : most;
}

/** Slots still kept free for Titan+ and staff: those on the server fill them first (#3457). `joining` does not count. */
int Reserved_Kept(int joining = 0)
{
	return Reserved_Left(Reserved_Slots(), Reserved_CountMembers(joining));
}

static bool Reserved_WasAdmitted(int client)
{
	return s_iAdmitted[client] != 0 && s_iAdmitted[client] == GetClientUserId(client);
}

static void Reserved_Admit(int client)
{
	s_iAdmitted[client] = GetClientUserId(client);
}

/** The website's own answer is here: not the saved copy, not an error. */
static bool Reserved_IsRoleLive(int client)
{
	if (!g_bApi)
	{
		return false;
	}
	JSONObject roles = view_as<JSONObject>(TitanAPI_GetJSON(client, "roles"));
	if (roles == null)
	{
		return false;
	}
	bool live = !roles.HasKey("error");
	delete roles;
	return live;
}

/** The live role is still on its way (never while the API is down). */
static bool Reserved_IsRoleLoading(int client)
{
	return g_bApi && TitanAPI_IsOnline() && TitanAPI_GetPlayerLoadState(client) == TitanLoad_Loading;
}

/** Titan+ (t), staff (a, b or root) or any website staff role. */
static bool Reserved_IsMember(int client)
{
	if ((GetUserFlagBits(client) & (ADMFLAG_RESERVATION | ADMFLAG_GENERIC | ADMFLAG_CUSTOM6 | ADMFLAG_ROOT)) != 0)
	{
		return true;
	}
	char role[16];
	return g_bApi && TitanAPI_GetString(client, "roles.siteRole", role, sizeof(role)) && !StrEqual(role, "user");
}

/** User id of the member or staff on this client slot (0 = neither, or not known yet). */
static int s_iMember[MAXPLAYERS + 1];

/**
 * The same for somebody who was let in. Once known it holds for their whole connection: while the next map loads,
 * or their role is asked again, they have no flags. Not known yet counts as no member.
 */
static bool Reserved_IsKnownMember(int client)
{
	int user = GetClientUserId(client);
	if (s_iMember[client] != user && IsClientInGame(client) && Reserved_IsMember(client))
	{
		s_iMember[client] = user;
	}
	return s_iMember[client] == user;
}

/** Members and staff among the people let in before. */
static int Reserved_CountMembers(int joining = 0)
{
	int members = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (client != joining && IsClientConnected(client) && !IsFakeClient(client) && Reserved_WasAdmitted(client)
			&& !FarmTarget_Is(client) && Reserved_IsKnownMember(client))
		{
			members++;
		}
	}
	return members;
}

/** Nobody without Titan+ can join now. Everybody who holds a seat counts, also who is only connecting (droploading.sp). */
bool Reserved_IsFull()
{
	int people = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		people += IsClientConnected(client) && !IsFakeClient(client) ? 1 : 0;
	}
	int kept = Reserved_Kept();
	return people >= Reserved_Capacity() - kept;
}

/**
 * People let in before, also those still loading the next map. Others who are
 * joining right now do not count: they are checked in their own turn.
 */
static int Reserved_CountOthers(int client)
{
	int people = 0;
	for (int other = 1; other <= MaxClients; other++)
	{
		if (other != client && IsClientConnected(other) && !IsFakeClient(other) && Reserved_WasAdmitted(other))
		{
			people++;
		}
	}
	return people;
}

/** A slot anyone may take is left for this player. */
static bool Reserved_HasRoom(int client)
{
	return Reserved_IsOpen(Reserved_CountOthers(client), Reserved_Capacity(), Reserved_Kept(client));
}

/**
 * A human's Steam account is known and their map is only starting to load. On a full server the answer is known
 * as soon as their live role is here, so they hear it now and not after a load of a minute or more (#4870).
 * Nobody is let in here: who is not refused goes through Reserved_OnClientJoined as always.
 */
void Reserved_OnClientAuthorized(int client, const char[] auth)
{
	if (IsFakeClient(client) || FarmTarget_Is(client) || Reserved_WasAdmitted(client)
		|| FindAdminByIdentity(AUTHMETHOD_STEAM, auth) != INVALID_ADMIN_ID) // an admin of the server's own files
	{
		return;
	}
	CreateTimer(RESERVED_EARLY_SECONDS, Timer_ReservedEarly, GetClientUserId(client), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_ReservedEarly(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !g_bApi || IsClientInGame(client) || IsClientInKickQueue(client) || Reserved_WasAdmitted(client))
	{
		return Plugin_Stop;
	}
	bool loaded = TitanAPI_GetPlayerLoadState(client) == TitanLoad_Loaded;
	ReservedEarly answer = Reserved_EarlyAnswer(loaded, loaded && Reserved_IsRoleLive(client), Reserved_IsMemberByRole(client),
		Reserved_HasRoom(client));
	if (answer == ReservedEarly_Refuse)
	{
		Reserved_Refuse(client, " while the map loads");
	}
	return answer == ReservedEarly_Wait ? Plugin_Continue : Plugin_Stop;
}

/** Titan+ or staff by the website's answer alone: before they are in the game nobody has their admin flags yet. */
static bool Reserved_IsMemberByRole(int client)
{
	char role[16], flags[32];
	TitanAPI_GetString(client, "roles.siteRole", role, sizeof(role));
	TitanAPI_GetString(client, "roles.flags", flags, sizeof(flags));
	return Reserved_IsMemberRole(role, flags);
}

/**
 * A human passed the admin check, so their flags are known (titan-admin holds
 * the check until it has a role, live or saved). False: refused and
 * disconnected.
 */
bool Reserved_OnClientJoined(int client)
{
	if (Reserved_WasAdmitted(client))
	{
		return true;
	}
	if (!Reserved_HasRoom(client) && !Reserved_IsMember(client) && Reserved_IsRoleLoading(client))
	{
		s_flWaitSince[client] = GetEngineTime();
		CreateTimer(0.25, Timer_ReservedWait, GetClientUserId(client), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
		return true;
	}
	return Reserved_Decide(client);
}

public Action Timer_ReservedWait(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !IsClientInGame(client) || Reserved_WasAdmitted(client))
	{
		return Plugin_Stop;
	}
	if (Reserved_IsPlaying(client))
	{
		Reserved_Admit(client); // playing already: never removed
		return Plugin_Stop;
	}
	if (Reserved_IsRoleLoading(client) && GetEngineTime() - s_flWaitSince[client] < RESERVED_WAIT_SECONDS)
	{
		return Plugin_Continue;
	}
	Reserved_Decide(client);
	return Plugin_Stop;
}

/** Spawned with a team and a class. */
static bool Reserved_IsPlaying(int client)
{
	return IsPlayerAlive(client) && GetClientTeam(client) > 1 && TF2_GetPlayerClass(client) != TFClass_Unknown;
}

/** Let the player in, or tell them why not and disconnect them (false). */
static bool Reserved_Decide(int client)
{
	if (Reserved_HasRoom(client) || Reserved_IsMember(client) || !Reserved_IsRoleLive(client))
	{
		if (!Reserved_IsMember(client) && !Reserved_IsOpen(Reserved_CountOthers(client), Reserved_Capacity(), Reserved_Slots()))
		{
			LogMessage("Reserved slots: %L let in, %d of %d slots taken, %d still kept with %d members and staff here (#3457)",
				client, Reserved_CountOthers(client), Reserved_Capacity(), Reserved_Kept(client), Reserved_CountMembers(client));
		}
		Reserved_Admit(client);
		return true;
	}
	Reserved_Refuse(client, "");
	return false;
}

/** Say why and disconnect them. `when` is for the log. Keep both texts short: scripts/game/kick-texts.test.ts. */
static void Reserved_Refuse(int client, const char[] when)
{
	int reserved = Reserved_Kept(client);
	LogMessage("Reserved slots: %L refused%s, %d of %d slots taken and the last %d are for Titan+ and staff (#1479)",
		client, when, Reserved_CountOthers(client), Reserved_Capacity(), reserved);
	if (reserved == 1)
	{
		KickClient(client, "The last slot is reserved for Titan+ and staff. More servers: titan.tf/servers. Get Titan+: titan.tf/plus");
	}
	else
	{
		KickClient(client, "The last %d slots are reserved for Titan+ and staff. More servers: titan.tf/servers. Get Titan+: titan.tf/plus", reserved);
	}
}
