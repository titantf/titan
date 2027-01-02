// titan-chat: the members who boost this server (titantf/titan#6311). From the boost level that has
// it on, titan.tf names them in the bootstrap: `boosts.server.chatMarks` (SteamID64) get a mark by
// their name in the chat of this server, and `boosts.server.thanks` (names) are thanked in chat once
// a map, when it has players. A level that is lost sends empty lists, and both stop.

#define BOOSTER_MARK "\x07FFB74D▲ "
#define BOOSTERS_THANKS_TICK 30.0 // seconds

static StringMap s_hBoosters;
static bool s_bBooster[MAXPLAYERS + 1];

void Boosters_Init()
{
	s_hBoosters = new StringMap();
}

void Boosters_OnMapStart()
{
	CreateTimer(BOOSTERS_THANKS_TICK, Timer_BoostersThanks, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

/** On every bootstrap: who has the mark now. */
void Boosters_OnBootstrap()
{
	s_hBoosters.Clear();
	int count;
	if (g_bApi && TitanAPI_GetServerInt("boosts.server.chatMarks.length", count))
	{
		char path[48], steamId[24];
		for (int i = 0; i < count; i++)
		{
			FormatEx(path, sizeof(path), "boosts.server.chatMarks.%d", i);
			if (TitanAPI_GetServerString(path, steamId, sizeof(steamId)))
			{
				s_hBoosters.SetValue(steamId, true);
			}
		}
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		Boosters_Check(client);
	}
}

/** A player whose SteamID is known now, or a changed list. */
void Boosters_Check(int client)
{
	char steamId[24];
	bool found;
	s_bBooster[client] = s_hBoosters.Size > 0 && IsClientInGame(client) && !IsFakeClient(client)
		&& GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId)) && s_hBoosters.GetValue(steamId, found);
}

void Boosters_OnDisconnect(int client)
{
	s_bBooster[client] = false;
}

/** The mark before the name of a member who boosts this server, "" for others. */
void Boosters_Mark(int client, char[] out, int maxlen)
{
	strcopy(out, maxlen, s_bBooster[client] ? BOOSTER_MARK : "");
}

/** Waits for the first players of the map and for titan.tf, then thanks the boosters once. */
public Action Timer_BoostersThanks(Handle timer)
{
	int level;
	if (!g_bApi || !TitanAPI_GetServerInt("boosts.server.level", level) || !Boosters_AnyonePlays())
	{
		return Plugin_Continue;
	}
	int count;
	if (!TitanAPI_GetServerInt("boosts.server.thanks.length", count) || count <= 0)
	{
		return Plugin_Stop;
	}
	ArrayList names = new ArrayList(ByteCountToCells(MAX_NAME_LENGTH));
	char path[48], name[MAX_NAME_LENGTH], line[BOOSTERS_NAMES_MAX + 32];
	int all;
	for (int i = 0; i < count; i++)
	{
		FormatEx(path, sizeof(path), "boosts.server.thanks.%d", i);
		if (!TitanAPI_GetServerString(path, name, sizeof(name)))
		{
			continue;
		}
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		Chat_StripColorBytes(name);
		Format_StripNameTags(name);
		TrimString(name);
		if (name[0] != '\0')
		{
			names.PushString(name);
			all++;
		}
	}
	if (Boosters_Names(names, all, BOOSTERS_NAMES_MAX, line, sizeof(line)) > 0)
	{
		PrintToChatAll("%sLevel %d server, thanks to %s. Type %s!boosts%s to see what it gives.", TITAN_PLAIN, level, line, C_BLUE, C_WHITE);
		LogMessage("Thanked %d boosters of this server (level %d)", all, level);
	}
	delete names;
	return Plugin_Stop;
}

static bool Boosters_AnyonePlays()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client) && GetClientTeam(client) > 1)
		{
			return true;
		}
	}
	return false;
}
