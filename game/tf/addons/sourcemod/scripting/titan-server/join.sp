// titan-server: legacy connect flow of core.sp that is not player data.
// - Team auto-assign + class panel (core.sp:1348-1391, Client_ShowClassSelection):
//   MvM / boss modes (VSH, Deathrun, FF2, SF2) put the first human on BLU and
//   everyone else on RED; in The Hidden everyone joins RED (join-pure.sp); other modes: the
//   team of their party (join-party.sp), else balance RED/BLU (random on a tie). The class menu of the new
//   team opens one second later. `titan_join_autoteam 0` turns it off.
// - Empty-server reload (core.sp:1580-1584 → titan/update.sp Timer_RestartMap):
//   30 s after the last human left (not on a map change), an empty server
//   changes to the next map (or reloads the current one, as an idle server
//   always does). `titan_empty_reload 0` turns it off. The join messages live in
//   titan-players (connect.sp).
// - Welcome window: once per connection, a second after the player's first
//   spawn with a class (so after the class menu has closed: an "info" panel
//   opened while the class menu is up hides it, or is hidden by it), the
//   website's welcome page opens in the MOTD, signed in through the one-time
//   motd-link like titan-players' Motd_OpenSite, else signed out. The connect
//   MOTD (titan_dynamicmotd_url) is the same page. Never for bots, SourceTV or
//   replay (Join_ShouldWelcome, pure.sp). `titan_join_welcome 0` turns it off.
//   In Mann vs. Machine never over a wave (#3423): who comes in the middle of one gets it when
//   that wave is over. Never over a menu, a vote or the upgrade station, or with web pages off in TF2.

#define JOIN_EMPTY_RELOAD_DELAY 30.0
#define JOIN_WELCOME_DELAY 1.0
/** After a wave: the game shows its result first. */
#define JOIN_WELCOME_AFTER_WAVE 6.0
#define JOIN_WELCOME_PATH "/welcome?ingame=1"

ConVar g_cvJoinAutoTeam;
ConVar g_cvEmptyReload;
ConVar g_cvJoinWelcome;
Handle g_hEmptyReload;
/** Userid the welcome window last opened for, per slot. A map change keeps the userid, a reconnect gets a new one. */
static int s_iWelcomedUserId[MAXPLAYERS + 1];

void Join_Init()
{
	g_cvJoinAutoTeam = CreateConVar("titan_join_autoteam", "1", "1 = assign joining players a team and open the class menu (legacy core.sp).", _, true, 0.0, true, 1.0);
	g_cvEmptyReload = CreateConVar("titan_empty_reload", "1", "1 = change map 30 s after the last player left (legacy core.sp).", _, true, 0.0, true, 1.0);
	g_cvJoinWelcome = CreateConVar("titan_join_welcome", "1", "1 = open the welcome page in the MOTD once per connection, after the first class pick.", _, true, 0.0, true, 1.0);
	HookEvent("player_spawn", Join_OnPlayerSpawn);
	HookEventEx("mvm_wave_complete", Join_OnWaveOver, EventHookMode_PostNoCopy);
	HookEventEx("mvm_wave_failed", Join_OnWaveOver, EventHookMode_PostNoCopy);
}

/** The player is busy: look again after this. */
#define JOIN_WELCOME_BUSY 2.0
/** The same with a sign-in link fetched already: the website gives one per player per 30 seconds. */
#define JOIN_WELCOME_LINK_EVERY 31.0

/** Userid a look at the welcome page waits for, per slot (Join_WelcomeIn). */
static int s_iWelcomeSoon[MAXPLAYERS + 1];

static bool Join_CanWelcome(int client)
{
	bool human = IsClientInGame(client) && !IsFakeClient(client) && !IsClientSourceTV(client) && !IsClientReplay(client)
		&& !FarmTarget_Is(client);
	return !Join_WaveRuns(Server_IsPlayingMvM(), view_as<int>(GameRules_GetRoundState()))
		&& Join_ShouldWelcome(g_cvJoinWelcome.BoolValue, human, GetClientUserId(client), s_iWelcomedUserId[client],
		GetClientTeam(client), human ? view_as<int>(TF2_GetPlayerClass(client)) : 0, human && IsPlayerAlive(client));
}

/** The welcome page would cover something the player uses now: a menu, the upgrade station or a vote (#4872). */
static bool Join_IsBusy(int client)
{
	return GetClientMenu(client) != MenuSource_None || GetEntProp(client, Prop_Send, "m_bInUpgradeZone") != 0 || AfkVotes_IsVoteOn();
}

/** Look at this player again in `delay` seconds. One look at a time, or every spawn would start another one. */
static void Join_WelcomeIn(int client, float delay)
{
	int userId = GetClientUserId(client);
	if (s_iWelcomeSoon[client] != userId)
	{
		s_iWelcomeSoon[client] = userId;
		CreateTimer(delay, Timer_JoinWelcome, userId, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public void Join_OnPlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client != 0 && Join_CanWelcome(client))
	{
		Join_WelcomeIn(client, JOIN_WELCOME_DELAY);
	}
}

/** Players who came during the wave have not seen the page: most of them do not spawn again before the next one. */
public void Join_OnWaveOver(Event event, const char[] name, bool dontBroadcast)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client) && s_iWelcomedUserId[client] != GetClientUserId(client))
		{
			Join_WelcomeIn(client, JOIN_WELCOME_AFTER_WAVE);
		}
	}
}

public Action Timer_JoinWelcome(Handle timer, int userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0)
	{
		return Plugin_Stop;
	}
	s_iWelcomeSoon[client] = 0;
	if (!Join_CanWelcome(client))
	{
		return Plugin_Stop;
	}
	if (Join_IsBusy(client))
	{
		Join_WelcomeIn(client, JOIN_WELCOME_BUSY);
		return Plugin_Stop;
	}
	s_iWelcomedUserId[client] = userId;
	if (QueryClientConVar(client, "cl_disablehtmlmotd", Join_OnPagesQueried, userId) == QUERYCOOKIE_FAILED)
	{
		Join_AskWelcomeLink(client);
	}
	return Plugin_Stop;
}

/**
 * With web pages off in TF2 the window would show only the text of motd_default.txt, over the whole screen, and
 * they were shown that one when they connected. So it stays closed for them (#4871).
 */
public void Join_OnPagesQueried(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue, any userId)
{
	if (GetClientOfUserId(userId) != client || !IsClientInGame(client))
	{
		return;
	}
	if (result == ConVarQuery_Okay && StringToInt(cvarValue) != 0)
	{
		Idle_OnWelcome(client);
		return;
	}
	Join_AskWelcomeLink(client);
}

static void Join_AskWelcomeLink(int client)
{
	char steamId[24];
	if (!g_bApi || !TitanAPI_IsOnline() || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Join_OpenWelcome(client, "");
		return;
	}
	char route[64];
	Format(route, sizeof(route), "/players/%s/motd-link", steamId);
	StringMap query = new StringMap();
	query.SetString("redirect", JOIN_WELCOME_PATH);
	TitanAPI_Get(route, query, Join_OnWelcomeLink, GetClientUserId(client));
	delete query;
}

public void Join_OnWelcomeLink(int status, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !IsClientInGame(client))
	{
		return;
	}
	char url[512];
	if (status != 200 || body == null || !view_as<JSONObject>(body).GetString("url", url, sizeof(url))
		|| (StrContains(url, "https://") != 0 && StrContains(url, "http://") != 0))
	{
		url[0] = '\0';
	}
	Join_OpenWelcome(client, url);
}

/**
 * Open the page (`url` empty: signed out). The answers above take a moment: a wave can have started, or the player
 * died or opened a menu. Then it is not shown yet, and the next spawn, the end of the wave or the next look brings it.
 */
static void Join_OpenWelcome(int client, const char[] url)
{
	s_iWelcomedUserId[client] = 0;
	if (!Join_CanWelcome(client))
	{
		return;
	}
	if (Join_IsBusy(client))
	{
		Join_WelcomeIn(client, JOIN_WELCOME_LINK_EVERY);
		return;
	}
	s_iWelcomedUserId[client] = GetClientUserId(client);
	DropWatch_OnWelcomePage(client);
	Idle_OnWelcome(client);
	if (url[0] == '\0')
	{
		Join_ShowPublicWelcome(client);
		return;
	}
	Titan_ShowMOTD(client, "", url, true);
}

/** Signed-out fallback: the same origin as every titan-server MOTD link (titan_server_web_url). */
static void Join_ShowPublicWelcome(int client)
{
	char url[256];
	g_cvWebUrl.GetString(url, sizeof(url));
	StrCat(url, sizeof(url), JOIN_WELCOME_PATH);
	Titan_ShowMOTD(client, "", url, true);
}

void Join_OnMapStart()
{
	g_hEmptyReload = null;   // TIMER_FLAG_NO_MAPCHANGE timers die with the map
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iWelcomeSoon[client] = 0;
	}
}

/** Legacy boss / MvM team rule: the first human defends BLU. */
static bool Join_IsBossOrMvM()
{
	return Server_IsMvM() || Server_TypeContains("VS Saxton Hale") || Server_TypeContains("Deathrun")
		|| Server_TypeContains("Freak Fortress") || Server_TypeContains("Slender Fortress");
}

void Join_OnClientPutInServer(int client)
{
	if (IsFakeClient(client) || FarmTarget_Is(client) || !g_cvJoinAutoTeam.BoolValue)
	{
		return;
	}
	int red = 0, blue = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i != client && Server_IsHuman(i))
		{
			TFTeam team = TF2_GetClientTeam(i);
			if (team == TFTeam_Blue)
			{
				blue++;
			}
			else if (team == TFTeam_Red)
			{
				red++;
			}
		}
	}
	char forced[16], type[64];
	FindConVar("mp_humans_must_join_team").GetString(forced, sizeof(forced));
	Server_GetType(type, sizeof(type));
	TFTeam team = view_as<TFTeam>(Join_ForcedTeam(forced));
	if (team == TFTeam_Unassigned)
	{
		team = view_as<TFTeam>(Join_ModeTeam(type));
	}
	if (team != TFTeam_Unassigned)
	{
		// Boss and raid maps, The Hidden: the other side has no room. TF2 checks this cvar only in "jointeam", not in ChangeClientTeam.
	}
	else if (Join_IsBossOrMvM())
	{
		team = blue == 0 ? TFTeam_Blue : TFTeam_Red;
	}
	else if ((team = Join_FindPartyTeam(client, red, blue)) != TFTeam_Unassigned)
	{
		// With their party: the teams stay within mp_teams_unbalance_limit.
	}
	else if (red != blue)
	{
		team = red > blue ? TFTeam_Blue : TFTeam_Red;
	}
	else
	{
		team = GetRandomInt(0, 1) == 0 ? TFTeam_Red : TFTeam_Blue;
	}
	ChangeClientTeam(client, view_as<int>(team));
	CreateTimer(1.0, Timer_JoinClassPanel, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_JoinClassPanel(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client != 0 && IsClientInGame(client) && !IsFakeClient(client))
	{
		ShowVGUIPanel(client, TF2_GetClientTeam(client) == TFTeam_Blue ? "class_blue" : "class_red");
	}
	return Plugin_Stop;
}

void Join_OnClientDisconnect(int client)
{
	if (IsFakeClient(client) || FarmTarget_Is(client) || !g_cvEmptyReload.BoolValue || g_hEmptyReload != null)
	{
		return;
	}
	// The leaving client still counts here; the timer re-checks after 30 s. A map
	// change kills the timer (TIMER_FLAG_NO_MAPCHANGE), so transitions never reload.
	g_hEmptyReload = CreateTimer(JOIN_EMPTY_RELOAD_DELAY, Timer_EmptyReload, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_EmptyReload(Handle timer)
{
	g_hEmptyReload = null;
	if (Server_CountConnectedHumans() != 0)
	{
		return Plugin_Stop;
	}
	char map[PLATFORM_MAX_PATH];
	Idle_ReloadMap(map, sizeof(map));
	LogMessage("No players on the server: changing to %s.", map);
	ForceChangeLevel(map, "Empty server reload");
	return Plugin_Stop;
}
