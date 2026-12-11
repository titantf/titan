// titan-chat: Join, Leave and Join Team Message items (owner seq 2119).
//
// One chat line to everyone per event, in the item's colour, with {name} and
// {team} filled in (include/titan/item-effects.inc). The server checked the
// text; it is checked again here. Never for bots. Rate limits:
// - Join and Leave: once per TITAN_FX_JOIN_LEAVE_COOLDOWN seconds per player
//   (SteamID), so reconnecting cannot spam the chat; a map change announces
//   nothing (the players carried over are remembered like titan-players'
//   connect messages);
// - Join Team: once per TITAN_FX_TEAM_MESSAGE_COOLDOWN seconds per player.

#define ITEM_MESSAGE_CARRY_SECONDS 300

enum struct ItemMessages
{
	char join[TITAN_FX_TEXT_LEN];
	char joinColor[TITAN_FX_COLOR_LEN];
	char leave[TITAN_FX_TEXT_LEN];
	char leaveColor[TITAN_FX_COLOR_LEN];
	char team[TITAN_FX_TEXT_LEN];
	char teamColor[TITAN_FX_COLOR_LEN];
	bool joinShown;
	int lastTeam;
}

static ItemMessages g_Messages[MAXPLAYERS + 1];
static StringMap g_hLastJoinLeave;
static StringMap g_hCarried;

void ItemMessages_Init()
{
	g_hLastJoinLeave = new StringMap();
	g_hCarried = new StringMap();
	HookEvent("player_team", Event_ItemMessagesTeam);
	HookEvent("player_disconnect", Event_ItemMessagesDisconnect, EventHookMode_Pre);
}

void ItemMessages_OnPutInServer(int client)
{
	ItemMessages empty;
	g_Messages[client] = empty;
}

/** Remember a player carried over by a map change: their reconnect is not a join. */
void ItemMessages_OnUnloading(int client, bool mapChange)
{
	char steamId[24];
	if (mapChange && Chat_IsHuman(client) && GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId)))
	{
		g_hCarried.SetValue(steamId, GetTime());
	}
}

/** Read the three message items (called by Cache_Load). */
void ItemMessages_OnCache(int client)
{
	ItemMessages m;
	m = g_Messages[client];
	TitanFx_Read(client, TITAN_FX_SLOT_JOINMESSAGE, TITAN_FX_MESSAGE_MAX, false, m.joinColor, sizeof(m.joinColor),
		m.join, sizeof(m.join));
	TitanFx_Read(client, TITAN_FX_SLOT_LEAVEMESSAGE, TITAN_FX_MESSAGE_MAX, false, m.leaveColor, sizeof(m.leaveColor),
		m.leave, sizeof(m.leave));
	TitanFx_Read(client, TITAN_FX_SLOT_JOINTEAMMESSAGE, TITAN_FX_MESSAGE_MAX, false, m.teamColor, sizeof(m.teamColor),
		m.team, sizeof(m.team));
	g_Messages[client] = m;
}

/** Whether `client` may show a Join or Leave Message now (and start the cooldown). */
static bool ItemMessages_TakeJoinLeave(int client)
{
	char steamId[24];
	if (!GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId)))
	{
		return false;
	}
	int last;
	int now = GetTime();
	if (g_hLastJoinLeave.GetValue(steamId, last) && now - last < TITAN_FX_JOIN_LEAVE_COOLDOWN)
	{
		return false;
	}
	g_hLastJoinLeave.SetValue(steamId, now);
	return true;
}

static bool ItemMessages_TakeCarried(int client)
{
	char steamId[24];
	int at;
	if (!GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId)) || !g_hCarried.GetValue(steamId, at))
	{
		return false;
	}
	g_hCarried.Remove(steamId);
	return GetTime() - at <= ITEM_MESSAGE_CARRY_SECONDS;
}

static void ItemMessages_Print(int client, const char[] template, const char[] color, int team)
{
	char name[MAX_NAME_LENGTH], teamName[16], text[CHAT_MAX_FORMATTED];
	GetClientName(client, name, sizeof(name));
	TitanFx_TeamName(team, teamName, sizeof(teamName));
	TitanFx_Render(template, name, teamName, text, sizeof(text));
	for (int target = 1; target <= MaxClients; target++)
	{
		if (Chat_IsHuman(target))
		{
			PrintToChat(target, "\x01\x07%s%s", color, text);
		}
	}
}

/** The first full load of a connection shows the Join Message (titan-chat.sp TitanAPI_OnPlayerLoaded). */
void ItemMessages_OnLoaded(int client)
{
	if (!Chat_IsHuman(client) || g_Messages[client].joinShown)
	{
		return;
	}
	g_Messages[client].joinShown = true;
	if (ItemMessages_TakeCarried(client) || g_Messages[client].join[0] == '\0' || !ItemMessages_TakeJoinLeave(client))
	{
		return;
	}
	ItemMessages_Print(client, g_Messages[client].join, g_Messages[client].joinColor, GetClientTeam(client));
}

public void Event_ItemMessagesDisconnect(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!Chat_IsHuman(client) || event.GetBool("bot") || g_Messages[client].leave[0] == '\0'
		|| !ItemMessages_TakeJoinLeave(client))
	{
		return;
	}
	ItemMessages_Print(client, g_Messages[client].leave, g_Messages[client].leaveColor, GetClientTeam(client));
}

public void Event_ItemMessagesTeam(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	int team = event.GetInt("team");
	if (!Chat_IsHuman(client) || event.GetBool("disconnect") || team < 1 || team == event.GetInt("oldteam")
		|| g_Messages[client].team[0] == '\0')
	{
		return;
	}
	int now = GetTime();
	if (g_Messages[client].lastTeam != 0 && now - g_Messages[client].lastTeam < TITAN_FX_TEAM_MESSAGE_COOLDOWN)
	{
		return;
	}
	g_Messages[client].lastTeam = now;
	ItemMessages_Print(client, g_Messages[client].team, g_Messages[client].teamColor, team);
}
