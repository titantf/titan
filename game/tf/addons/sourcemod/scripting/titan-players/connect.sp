// titan-players: join messages (legacy core.sp OnClientConnect "is joining."
// and Timer_ConnectMessage, scheduled 5 s after the account loaded by
// titan/item/loadout/function.sp:55-56).
// - "<name> is joining." to everyone when a player starts connecting;
// - 5 s after their account loaded: "[★ ]<name> (Level X Pos Y) joined from
//   <country>" to every player with the `connectNotifications` setting
//   ("Connects", default on); ★ when they joined from their server favourites.
//   The joining player then gets the Titan+ line (plus.sp).
// Map changes are not announced: the players carried over by a map change
// (TitanAPI_OnPlayerUnloading with mapChange) are remembered by IP for a few
// minutes and skipped when they reconnect on the new map.
// The legacy Halloween / Christmas joke countries are not ported.

#define CONNECT_CARRY_SECONDS 300
#define CONNECT_MESSAGE_DELAY 5.0

static StringMap g_hCarried;
static bool g_bTransition[MAXPLAYERS + 1];
static bool g_bAnnounced[MAXPLAYERS + 1];

void Connect_Init()
{
	g_hCarried = new StringMap();
}

/** Remembers a player leaving through a map change (they will reconnect). */
void Connect_OnUnloading(int client, bool mapChange)
{
	char ip[64];
	if (mapChange && Players_IsHuman(client) && GetClientIP(client, ip, sizeof(ip)))
	{
		g_hCarried.SetValue(ip, GetTime());
	}
}

static bool Connect_TakeCarried(int client)
{
	char ip[64];
	int at;
	if (!GetClientIP(client, ip, sizeof(ip)) || !g_hCarried.GetValue(ip, at))
	{
		return false;
	}
	g_hCarried.Remove(ip);
	return GetTime() - at <= CONNECT_CARRY_SECONDS;
}

public bool OnClientConnect(int client, char[] rejectmsg, int maxlen)
{
	g_bAnnounced[client] = false;
	g_bTransition[client] = false;
	if (IsFakeClient(client))
	{
		return true;
	}
	g_bTransition[client] = Connect_TakeCarried(client);
	if (!g_bTransition[client])
	{
		PrintToChatAll("\x0799CCFF%N \x07FFFFFFis joining.", client);
	}
	return true;
}

void Connect_OnPlayerLoaded(int client)
{
	if (g_bAnnounced[client] || !Players_IsHuman(client))
	{
		return;
	}
	g_bAnnounced[client] = true;
	if (!g_bTransition[client])
	{
		CreateTimer(CONNECT_MESSAGE_DELAY, Timer_ConnectMessage, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** Legacy article rule: "The United States", "The Netherlands", ... */
static void Connect_Country(int client, char[] country, int maxlen)
{
	char ip[64];
	country[0] = '\0';
	if (GetClientIP(client, ip, sizeof(ip)))
	{
		GeoipCountry(ip, country, maxlen);
	}
	if (country[0] == '\0')
	{
		strcopy(country, maxlen, "Unknown Country");
		return;
	}
	static const char articles[][] =
	{
		"United", "Republic", "Federation", "Island", "Netherlands", "Isle", "Bahamas", "Maldives", "Philippines", "Vatican"
	};
	for (int i = 0; i < sizeof(articles); i++)
	{
		if (StrContains(country, articles[i], false) != -1)
		{
			Format(country, maxlen, "The %s", country);
			return;
		}
	}
}

public Action Timer_ConnectMessage(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !Players_IsHuman(client))
	{
		return Plugin_Stop;
	}
	char country[64], method[64], star[16];
	Connect_Country(client, country, sizeof(country));
	if (GetClientInfo(client, "cl_connectmethod", method, sizeof(method)) && StrEqual(method, "serverbrowser_favorites"))
	{
		strcopy(star, sizeof(star), "\x07FFD700★ ");
	}
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Players_IsHuman(i) && Setting_Get(i, "connectNotifications", 1) != 0)
		{
			PrintToChat(i, "%s\x0799CCFF%N \x07FFFFFF(Level %d Pos %d) joined from %s", star, client,
				g_Player[client].level, g_Player[client].rankGlobal, country);
		}
	}
	Plus_PrintLine(client);
	return Plugin_Stop;
}
