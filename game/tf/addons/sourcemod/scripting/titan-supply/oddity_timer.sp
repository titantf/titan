// Oddities on a timer (titantf/titan#3711): every 5 to 7 minutes of play two of
// them come up somewhere on the map, for four minutes. Everyone can collect each
// once. Contracts such as "Collect Tables" and "Find Items in Hightower" count
// only these: the ones at fixed spots are end-game oddities, with codes of their
// own. One of the two is a thing that a contract of someone here asks for, when
// there is one. Not on the servers where play pays nothing.

#define ODDITY_FIRST 180.0  // seconds from the map start to the first pair
#define ODDITY_EVERY_MIN 300.0
#define ODDITY_EVERY_MAX 420.0
#define ODDITY_RETRY 15.0   // nobody here, no round or no spot yet
#define ODDITY_LIFETIME 240.0
#define ODDITY_PAIR 2
#define ODDITY_SPOT 2       // the first of g_flPosOddity to use: Halloween's pair has 0 and 1
#define ODDITY_CONTRACTS 96 // contracts looked at: as many as titan-challenges keeps

static ArrayList s_hOddityWanted; // law codes that open contracts ask for, once per contract
static bool s_bOddityHint[MAXPLAYERS + 1];
static int s_iOddityScan;

void OddityTimer_Schedule(float seconds)
{
	CreateTimer(seconds, Timer_Oddities, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_Oddities(Handle timer)
{
	if (Util_IsFarmMode() || Util_IsDodgeball())
	{
		return Plugin_Stop;
	}
	if (!Oddity_CanCome())
	{
		OddityTimer_Schedule(ODDITY_RETRY);
		return Plugin_Stop;
	}
	if (s_hOddityWanted == null)
	{
		s_hOddityWanted = new ArrayList(ByteCountToCells(48));
	}
	s_hOddityWanted.Clear();
	s_iOddityScan = 0;
	// One player at a time: all contracts of a full server in one frame would be felt.
	CreateTimer(0.1, Timer_OddityContracts, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

static bool Oddity_CanCome()
{
	return Titan_CountPlayers() >= 1 && Util_IsRoundActive()
		&& Util_IsSpot(g_flPosOddity[ODDITY_SPOT]) && Util_IsSpot(g_flPosOddity[ODDITY_SPOT + 1]);
}

public Action Timer_OddityContracts(Handle timer)
{
	while (++s_iOddityScan <= MaxClients)
	{
		s_bOddityHint[s_iOddityScan] = false;
		if (g_bApi && IsClientInGame(s_iOddityScan) && !IsFakeClient(s_iOddityScan))
		{
			Oddity_ReadContracts(s_iOddityScan);
			return Plugin_Continue;
		}
	}
	if (!Oddity_CanCome())
	{
		OddityTimer_Schedule(ODDITY_RETRY);
		return Plugin_Stop;
	}
	Oddity_SpawnPair();
	OddityTimer_Schedule(GetRandomFloat(ODDITY_EVERY_MIN, ODDITY_EVERY_MAX));
	return Plugin_Stop;
}

/** What the open contracts of `client` ask to collect, their own code or that of one of their parts. */
static void Oddity_ReadContracts(int client)
{
	char path[64];
	int count = TitanAPI_GetArrayLength(client, "challenges.items");
	for (int i = 0; i < count && i < ODDITY_CONTRACTS; i++)
	{
		FormatEx(path, sizeof(path), "challenges.items.%d", i);
		Oddity_ReadTask(client, path);
		FormatEx(path, sizeof(path), "challenges.items.%d.objectives", i);
		int parts = TitanAPI_GetArrayLength(client, path);
		for (int n = 0; n < parts; n++)
		{
			FormatEx(path, sizeof(path), "challenges.items.%d.objectives.%d", i, n);
			Oddity_ReadTask(client, path);
		}
	}
}

static void Oddity_ReadTask(int client, const char[] task)
{
	char path[80], code[48];
	FormatEx(path, sizeof(path), "%s.module", task);
	if (!TitanAPI_GetString(client, path, code, sizeof(code)) || StrContains(code, "collect_") != 0)
	{
		return;
	}
	int goal, progress;
	FormatEx(path, sizeof(path), "%s.goal", task);
	TitanAPI_GetInt(client, path, goal);
	FormatEx(path, sizeof(path), "%s.progress", task);
	TitanAPI_GetInt(client, path, progress);
	if (progress >= goal)
	{
		return;
	}
	if (StrEqual(code, LAW_COLLECT_ITEM))
	{
		s_bOddityHint[client] = true; // any oddity counts
	}
	else if (Oddity_ModelFor(code) != -1)
	{
		s_bOddityHint[client] = true;
		s_hOddityWanted.PushString(code);
	}
}

/** A random oddity model that counts for `code`, -1 when none does. */
static int Oddity_ModelFor(const char[] code)
{
	int pick = -1, seen;
	char own[48];
	for (int i = 0; i < sizeof(g_sOddityModels); i++)
	{
		Oddity_LawCode(g_sOddityModels[i], own, sizeof(own));
		if (StrEqual(own, code) && GetRandomInt(1, ++seen) == 1)
		{
			pick = i;
		}
	}
	return pick;
}

static void Oddity_SpawnPair()
{
	int models[ODDITY_PAIR];
	for (int i = 0; i < ODDITY_PAIR; i++)
	{
		models[i] = GetRandomInt(0, sizeof(g_sOddityModels) - 1);
	}
	char code[48];
	if (s_hOddityWanted.Length > 0)
	{
		s_hOddityWanted.GetString(GetRandomInt(0, s_hOddityWanted.Length - 1), code, sizeof(code));
		models[0] = Oddity_ModelFor(code);
	}
	for (int i = 0; i < ODDITY_PAIR; i++)
	{
		Oddity_Spawn(g_sOddityModels[models[i]], "", g_flPosOddity[ODDITY_SPOT + i], 2.0, false, false, ODDITY_LIFETIME);
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_bOddityHint[client] && IsClientInGame(client))
		{
			PrintToChat(client, "\x07E0DA66Two oddities have come up somewhere on the map, for %d minutes. Go up to one and hold [RELOAD] to collect it.", RoundFloat(ODDITY_LIFETIME / 60.0));
		}
	}
	LogMessage("Oddities: %s and %s came up (a contract asks for: %s)",
		g_sOddityModels[models[0]], g_sOddityModels[models[1]], code[0] != '\0' ? code : "none");
}
