// titan-server: tells a player who joins with outdated Titan content packs how to
// update them (#1442). Nobody is refused, kicked or kept waiting for it.
//
// A server can't see a player's files. Titan Launcher reports the packs to the
// player's own account, and the answer launcherlog.sp gets after a join (one
// question per join, in the background) carries `outdatedPacks`: names of the
// outdated ones, [] when all are current, null without a report. No answer, an
// older API or no report: no line in chat and none in the log.
//
// The chat line comes PACKWARN_DELAY seconds after the player is in game, once
// per join, and once per map for a player who reconnects. One log line each:
//   [Packs] [U:1:123] current map=<map>
//   [Packs] [U:1:123] outdated, warned in chat: Titan Maps and 2 more map=<map>
//   [Packs] [U:1:123] outdated, already warned on this map: Titan Maps map=<map>

#define PACKWARN_DELAY 10.0

/** Steam ids warned on this map. */
static StringMap s_PacksWarned;

/** The player the slot's warning is for (userid), 0 = none waiting. */
static int s_iPackUserId[MAXPLAYERS + 1];
static char s_sPackId[MAXPLAYERS + 1][32];
static char s_sPackNames[MAXPLAYERS + 1][128];

void PackWarn_Init()
{
	s_PacksWarned = new StringMap();
}

void PackWarn_OnMapStart()
{
	s_PacksWarned.Clear();
}

/** titan.tf answered for a join; the player may still be loading, or gone. */
void PackWarn_OnAnswer(int userid, const char[] id, JSONObject answer)
{
	if (!answer.HasKey("outdatedPacks") || answer.IsNull("outdatedPacks"))
	{
		return;
	}
	JSONArray packs = view_as<JSONArray>(answer.Get("outdatedPacks"));
	if (packs == null)
	{
		return;
	}
	int count = packs.Length;
	char first[96];
	if (count > 0)
	{
		packs.GetString(0, first, sizeof(first));
	}
	delete packs;

	if (count == 0)
	{
		char map[PLATFORM_MAX_PATH];
		Server_GetMapName(map, sizeof(map));
		LogMessage("[Packs] %s current map=%s", id, map);
		return;
	}
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return;
	}
	TitanAPI_SanitizeRemoteText(first, sizeof(first));
	PackWarn_Names(first, count, s_sPackNames[client], sizeof(s_sPackNames[]));
	strcopy(s_sPackId[client], sizeof(s_sPackId[]), id);
	s_iPackUserId[client] = userid;
	if (IsClientInGame(client))
	{
		PackWarn_Schedule(userid);
	}
}

/** Also runs after a map change: a warning the change cut off comes on the new map. */
void PackWarn_OnClientPutInServer(int client)
{
	int userid = GetClientUserId(client);
	if (s_iPackUserId[client] == userid)
	{
		PackWarn_Schedule(userid);
	}
}

static void PackWarn_Schedule(int userid)
{
	CreateTimer(PACKWARN_DELAY, Timer_PackWarn, userid, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_PackWarn(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !IsClientInGame(client) || s_iPackUserId[client] != userid)
	{
		return Plugin_Stop;
	}
	s_iPackUserId[client] = 0;

	char map[PLATFORM_MAX_PATH];
	Server_GetMapName(map, sizeof(map));
	// False when the player is in the list already.
	bool first = s_PacksWarned.SetValue(s_sPackId[client], 1, false);
	if (first)
	{
		Titan_PrintToChat(client, "Your Titan content is out of date: %s. Close TF2 and let Titan Launcher update it. Type /launcher to open its page.", s_sPackNames[client]);
	}
	LogMessage("[Packs] %s outdated, %s: %s map=%s", s_sPackId[client],
		first ? "warned in chat" : "already warned on this map", s_sPackNames[client], map);
	return Plugin_Stop;
}
