// titan-server: tells a player whose Titan content is outdated how to update it, and keeps
// Titan's custom content off for that player until then (#1442, contentoff.sp). Nobody is
// refused, kicked or kept waiting for it: every question runs in the background.
//
// A server can't see a player's files. Titan Launcher reports the packs to the player's own
// account, and titan.tf names the outdated ones that this map uses in `outdatedPacks`: [] when
// all are current, null without a report. No answer, an older API or no report: no line in chat,
// none in the log, and nothing is turned off.
//
//   1. launcherlog.sp asks once per join. Outdated: custom content is off from the first moment.
//   2. PACKWARN_DELAY after the player entered it is asked again, because the launcher reports an
//      update up to a minute late. Still outdated: the chat line, once per join.
//   3. While it is off, every PACKWARN_AGAIN: not outdated any more turns it on again.
// `currentPacks` in the same answer names the packs that are on and current. With Titan Core among them
// the player's game has our model files (titan-cosmetics/skin_viewers.sp, #2074).
//
// A player with a report is also asked about on the next map, which may use other packs.
//
// One log line each, without names or Steam ids:
//   [Packs] current join, custom content on map=<map>
//   [Packs] outdated join: Titan Core and 2 more, custom content off, warned in chat map=<map>
//   [Packs] outdated join: Titan Core, custom content off, already warned on this map map=<map>
//   [Packs] outdated on a later map: Titan Core, custom content off, warned in chat map=<map>
//   [Packs] not outdated any more, custom content on again map=<map>
//   [Packs] no launcher report any more, custom content on again map=<map>

#define PACKWARN_DELAY 10.0
/** After a map change everyone enters at once: spread the questions. */
#define PACKWARN_SPREAD 5.0
#define PACKWARN_AGAIN 60.0

/** Players (SteamID64) warned on this map: a reconnect does not repeat the line. */
static StringMap s_PacksWarned;

/** The join (userid) the rest of the slot is about, 0 = none with a report. */
static int s_iPackUserId[MAXPLAYERS + 1];
/** Outdated packs in the last answer, PACKS_NO_REPORT without a report. */
static int s_iPackCount[MAXPLAYERS + 1];
/** Titan Core was on and current in the last answer. */
static bool s_bPackCore[MAXPLAYERS + 1];
static char s_sPackSteam64[MAXPLAYERS + 1][32];
static char s_sPackNames[MAXPLAYERS + 1][96];
/** The map of the last answer, and of the last question. */
static char s_sPackMap[MAXPLAYERS + 1][PLATFORM_MAX_PATH];
static char s_sPackAsked[MAXPLAYERS + 1][PLATFORM_MAX_PATH];
/** The log has the line of this join. */
static bool s_bPackLogged[MAXPLAYERS + 1];
/** The player was told that content is off. */
static bool s_bPackWarned[MAXPLAYERS + 1];
static Handle s_hPackTimer[MAXPLAYERS + 1];

void PackWarn_Init()
{
	s_PacksWarned = new StringMap();
}

void PackWarn_OnMapStart()
{
	s_PacksWarned.Clear();
}

/** titan.tf answered for a join; the player may still be loading, or gone. */
void PackWarn_OnAnswer(int userid, const char[] steam64, JSONObject answer)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return;
	}
	PackWarn_Read(client, answer);
	if (s_iPackCount[client] == PACKS_NO_REPORT)
	{
		s_iPackUserId[client] = 0;
		return;
	}
	s_iPackUserId[client] = userid;
	s_bPackLogged[client] = false;
	s_bPackWarned[client] = false;
	strcopy(s_sPackSteam64[client], sizeof(s_sPackSteam64[]), steam64);
	if (IsClientInGame(client))
	{
		PackWarn_Entered(client);
	}
}

/** Also runs after a map change, with the answer of the last map. */
void PackWarn_OnClientPutInServer(int client)
{
	if (PackWarn_Follows(client, GetClientUserId(client)))
	{
		PackWarn_Entered(client);
	}
}

/** Also runs on a map change: PackWarn_OnClientPutInServer goes on from there. */
void PackWarn_OnClientDisconnect(int client)
{
	delete s_hPackTimer[client];
}

static bool PackWarn_Follows(int client, int userid)
{
	return client > 0 && s_iPackUserId[client] == userid;
}

/** The answer into the slot. */
static void PackWarn_Read(int client, JSONObject answer)
{
	s_iPackCount[client] = PACKS_NO_REPORT;
	s_bPackCore[client] = PackWarn_HasCore(answer);
	Server_GetMapName(s_sPackMap[client], sizeof(s_sPackMap[]));
	if (!answer.HasKey("outdatedPacks") || answer.IsNull("outdatedPacks"))
	{
		return;
	}
	JSONArray packs = view_as<JSONArray>(answer.Get("outdatedPacks"));
	if (packs == null)
	{
		return;
	}
	s_iPackCount[client] = packs.Length;
	if (packs.Length > 0)
	{
		char first[64];
		packs.GetString(0, first, sizeof(first));
		TitanAPI_SanitizeRemoteText(first, sizeof(first));
		PackWarn_Names(first, packs.Length, s_sPackNames[client], sizeof(s_sPackNames[]));
	}
	delete packs;
}

/** An older API does not say: then the player's own settings decide (titan-cosmetics/custom_taunts_viewers.sp). */
static bool PackWarn_HasCore(JSONObject answer)
{
	if (!answer.HasKey("currentPacks") || answer.IsNull("currentPacks"))
	{
		return false;
	}
	JSONArray packs = view_as<JSONArray>(answer.Get("currentPacks"));
	bool core = false;
	char key[64];
	for (int i = 0; packs != null && i < packs.Length && !core; i++)
	{
		packs.GetString(i, key, sizeof(key));
		core = StrEqual(key, "core");
	}
	delete packs;
	return core;
}

/** The player is in the game and there is an answer, maybe of the last map. */
static void PackWarn_Entered(int client)
{
	char map[PLATFORM_MAX_PATH];
	Server_GetMapName(map, sizeof(map));
	// Next frame: every plugin has reset the slot by then.
	RequestFrame(Frame_PackOff, s_iPackUserId[client]);
	if (s_iPackCount[client] <= 0 && StrEqual(map, s_sPackMap[client]))
	{
		PackWarn_Act(client, map);
		return;
	}
	PackWarn_Schedule(client, PACKWARN_DELAY + GetRandomFloat(0.0, PACKWARN_SPREAD));
}

public void Frame_PackOff(any userid)
{
	int client = GetClientOfUserId(userid);
	if (!PackWarn_Follows(client, userid) || !IsClientInGame(client))
	{
		return;
	}
	ContentOff_SetCore(client, s_bPackCore[client]);
	if (s_iPackCount[client] > 0)
	{
		ContentOff_Set(client, true);
	}
}

static void PackWarn_Schedule(int client, float wait)
{
	delete s_hPackTimer[client];
	s_hPackTimer[client] = CreateTimer(wait, Timer_PackCheck, client);
}

/** The timer ends with the client's slot (PackWarn_OnClientDisconnect), so the index is safe. */
public Action Timer_PackCheck(Handle timer, int client)
{
	s_hPackTimer[client] = null;
	if (!IsClientInGame(client) || !PackWarn_Follows(client, GetClientUserId(client)))
	{
		return Plugin_Stop;
	}
	if (!g_bApi)
	{
		PackWarn_Schedule(client, PACKWARN_AGAIN);
		return Plugin_Stop;
	}
	char path[64];
	Format(path, sizeof(path), "/players/%s/launcher", s_sPackSteam64[client]);
	Server_GetMapName(s_sPackAsked[client], sizeof(s_sPackAsked[]));
	StringMap query = new StringMap();
	query.SetString("map", s_sPackAsked[client]);
	TitanAPI_Get(path, query, OnPackCheck, s_iPackUserId[client]);
	delete query;
	return Plugin_Stop;
}

public void OnPackCheck(int httpStatus, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (!PackWarn_Follows(client, userid) || !IsClientInGame(client))
	{
		return;
	}
	char map[PLATFORM_MAX_PATH];
	Server_GetMapName(map, sizeof(map));
	if (!StrEqual(map, s_sPackAsked[client]))
	{
		return; // the map changed meanwhile: the new one asks for itself
	}
	if (httpStatus == 200 && body != null)
	{
		PackWarn_Read(client, view_as<JSONObject>(body));
	}
	else if (!StrEqual(map, s_sPackMap[client]))
	{
		// No answer, and the last one is about another map: nothing to tell yet.
		PackWarn_Schedule(client, PACKWARN_AGAIN);
		return;
	}
	PackWarn_Act(client, map);
	if (s_iPackCount[client] > 0)
	{
		PackWarn_Schedule(client, PACKWARN_AGAIN);
	}
}

/** Does what the last answer asks for on this map. */
static void PackWarn_Act(int client, const char[] map)
{
	ContentOff_SetCore(client, s_bPackCore[client]);
	switch (PackWarn_Step(s_iPackCount[client], ContentOff_Is(client), s_bPackWarned[client]))
	{
		case PackStep_None:
		{
			// Told already. titan-api forgets it when it is reloaded, and may not know the
			// player yet right after a map change: say it again, which changes nothing else.
			if (s_iPackCount[client] > 0)
			{
				ContentOff_Set(client, true);
			}
		}
		case PackStep_Warn:
		{
			PackWarn_Tell(client, map);
		}
		case PackStep_On:
		{
			ContentOff_Set(client, false);
			if (s_bPackWarned[client])
			{
				s_bPackWarned[client] = false;
				Titan_PrintPlain(client, "Titan's custom content is on again for you.");
				LogMessage("[Packs] %s, custom content on again map=%s",
					s_iPackCount[client] == 0 ? "not outdated any more" : "no launcher report any more", map);
			}
			else if (s_iPackCount[client] == 0)
			{
				// Updated just before the join: the launcher's report came in meanwhile.
				PackWarn_LogCurrent(client, map);
			}
		}
		case PackStep_Current:
		{
			PackWarn_LogCurrent(client, map);
		}
	}
}

static void PackWarn_Tell(int client, const char[] map)
{
	s_bPackWarned[client] = true;
	bool off = ContentOff_Set(client, true);
	// False when the player is in the list already.
	bool first = s_PacksWarned.SetValue(s_sPackSteam64[client], 1, false);
	if (first && off)
	{
		Titan_PrintPlain(client, "Your Titan content is out of date: %s. Custom content is off for you until you update: close TF2 and let Titan Launcher do it. Type /launcher for its page.", s_sPackNames[client]);
	}
	else if (first)
	{
		Titan_PrintPlain(client, "Your Titan content is out of date: %s. Close TF2 and let Titan Launcher update it. Type /launcher to open its page.", s_sPackNames[client]);
	}
	LogMessage("[Packs] outdated %s: %s, custom content %s, %s map=%s",
		s_bPackLogged[client] ? "on a later map" : "join", s_sPackNames[client],
		off ? "off" : "still on (older titan-api)",
		first ? "warned in chat" : "already warned on this map", map);
	s_bPackLogged[client] = true;
}

/** Once per join; the next maps write nothing. */
static void PackWarn_LogCurrent(int client, const char[] map)
{
	if (!s_bPackLogged[client])
	{
		s_bPackLogged[client] = true;
		LogMessage("[Packs] current join, custom content on map=%s", map);
	}
}
