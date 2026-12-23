// titan-players: a player's first ever join (`social.discordInvited` false):
// Start here (help_guide.sp, #1562) opens by itself, once, and the Discord
// invite goes to chat (legacy titan/discord.sp, row 107). It waits until the
// player is in the game with nothing else on screen (Discord_CanOpen), and
// `players.discordInvited` is sent when it opened: who leaves before that
// gets it on the next join, who saw it never again.
// #1262: the invite is a chat line and not a hidden MOTD: that loaded 3.8 MB and closed the welcome page.

static ConVar g_cvDiscordUrl;
static Handle g_hInviteTimer[MAXPLAYERS + 1];
static float s_fFirstAlive[MAXPLAYERS + 1];
static StringMap s_hShown; // SteamID64s it opened for since the server started

void Discord_Init()
{
	g_cvDiscordUrl = CreateConVar("titan_discord_url", "https://discord.gg/VxPwYfXduh", "Discord invite opened once for new players (\"\" = off)");
	s_hShown = new StringMap();
}

/** The Discord invite (titan_discord_url), "" when it is off. */
void Discord_GetUrl(char[] url, int maxlen)
{
	g_cvDiscordUrl.GetString(url, maxlen);
}

/** From AskPluginLoad2. */
void Discord_MarkOptional()
{
	MarkNativeAsOptional("NativeVotes_IsVoteInProgress");
}

void Discord_OnDisconnect(int client)
{
	if (g_hInviteTimer[client] != null)
	{
		KillTimer(g_hInviteTimer[client]);
		g_hInviteTimer[client] = null;
	}
}

void Discord_OnPlayerLoaded(int client, bool fromCache)
{
	char steamId[24];
	bool seen;
	if (fromCache || g_Player[client].discordInvited || g_hInviteTimer[client] != null
		|| !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)) || s_hShown.GetValue(steamId, seen))
	{
		return;
	}
	s_fFirstAlive[client] = 0.0;
	g_hInviteTimer[client] = CreateTimer(1.0, Timer_FirstJoin, GetClientUserId(client), TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_FirstJoin(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return Plugin_Stop;
	}
	if (g_Player[client].discordInvited)
	{
		g_hInviteTimer[client] = null;
		return Plugin_Stop;
	}
	if (!g_bApi || !Discord_CanOpen(client))
	{
		return Plugin_Continue;
	}
	g_hInviteTimer[client] = null;
	HelpGuide_FirstJoin(client);
	char url[256], steamId[24];
	g_cvDiscordUrl.GetString(url, sizeof(url));
	if (url[0] != '\0')
	{
		PrintToChat(client, "%s Join our Discord: %s%s", CHAT_TAG, C_BLUE, url);
	}
	JSONObject payload = new JSONObject();
	TitanAPI_Emit(client, TITAN_EV_PLAYERS_DISCORD_INVITED, payload, TITAN_EV_PLAYERS_DISCORD_INVITED_FLAGS);
	delete payload;
	g_Player[client].discordInvited = true;
	if (TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		s_hShown.SetValue(steamId, true);
	}
	return Plugin_Stop;
}

#define FIRST_JOIN_PLAYED 8.0

native bool NativeVotes_IsVoteInProgress();

/**
 * In the game with a team and a class, for FIRST_JOIN_PLAYED seconds, and nothing on
 * screen that Start here would cover: no menu, no vote, not at the upgrade station.
 * A pressed movement or attack key says that no web page (the welcome page) and no
 * class menu is open: those take the keys, as include/titan/common/motd.inc uses too.
 */
static bool Discord_CanOpen(int client)
{
	if (!Players_IsHuman(client) || !IsPlayerAlive(client) || GetClientTeam(client) <= view_as<int>(TFTeam_Spectator)
		|| TF2_GetPlayerClass(client) == TFClass_Unknown)
	{
		return false;
	}
	float now = GetGameTime();
	if (s_fFirstAlive[client] == 0.0)
	{
		s_fFirstAlive[client] = now;
	}
	if (now - s_fFirstAlive[client] < FIRST_JOIN_PLAYED || (GetClientButtons(client) & TITAN_MOTD_INPUT) == 0
		|| GetClientMenu(client) != MenuSource_None || Discord_VoteRuns())
	{
		return false;
	}
	return !HasEntProp(client, Prop_Send, "m_bInUpgradeZone") || GetEntProp(client, Prop_Send, "m_bInUpgradeZone") == 0;
}

/** A SourceMod vote, a NativeVotes vote or the game's own vote is on. */
static bool Discord_VoteRuns()
{
	if (IsVoteInProgress() || (LibraryExists("nativevotes") && NativeVotes_IsVoteInProgress()))
	{
		return true;
	}
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "vote_controller")) != -1)
	{
		if (HasEntProp(entity, Prop_Send, "m_iActiveIssueIndex") && GetEntProp(entity, Prop_Send, "m_iActiveIssueIndex") != -1)
		{
			return true;
		}
	}
	return false;
}
