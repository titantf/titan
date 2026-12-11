// titan-players: Discord invite (legacy titan/discord.sp + titan/query.sp:169-175,
// row 107). 20 s after a player's first ever join (`social.discordInvited`
// false) the invite loads in a hidden MOTD and `players.discordInvited` is
// sent (idempotent flag on the server).

static ConVar g_cvDiscordUrl;
static Handle g_hInviteTimer[MAXPLAYERS + 1];

void Discord_Init()
{
	g_cvDiscordUrl = CreateConVar("titan_discord_url", "https://discord.gg/VxPwYfXduh", "Discord invite opened once for new players (\"\" = off)");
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
	if (fromCache || g_Player[client].discordInvited || g_hInviteTimer[client] != null)
	{
		return;
	}
	g_hInviteTimer[client] = CreateTimer(20.0, Timer_DiscordInvite, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_DiscordInvite(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return Plugin_Stop;
	}
	g_hInviteTimer[client] = null;
	char url[256];
	g_cvDiscordUrl.GetString(url, sizeof(url));
	if (url[0] == '\0' || !g_bApi || g_Player[client].discordInvited)
	{
		return Plugin_Stop;
	}
	Players_HiddenUrl(client, url);
	JSONObject payload = new JSONObject();
	TitanAPI_Emit(client, TITAN_EV_PLAYERS_DISCORD_INVITED, payload, TITAN_EV_PLAYERS_DISCORD_INVITED_FLAGS);
	delete payload;
	g_Player[client].discordInvited = true;
	return Plugin_Stop;
}
