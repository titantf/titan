// titan-chat: bot names (legacy titan/bot/function.sp: Bot_UpdateName and
// Server_GetRandomNames, row 213). Outside bot game modes (MvM, tower defense,
// bowling) bots take random real player names (GET /players/random-names,
// cached per map by titan-api), the dodgeball bot is the "Dodgeball Coach",
// and VSH / FF2 bosses take their boss name. The disabled bot chatter of the
// legacy file (random chat lines and voice spam, rows 214–216) is dropped.

static char g_sRandomNames[MAXPLAYERS + 1][MAX_NAME_LENGTH];

// Optional natives of the Saxton Hale and Freak Fortress 2 plugins (declared here
// in new-style syntax; resolved by name when those plugins are loaded).
native int VSH_GetSaxtonHaleUserId();
native int VSH_GetSpecialRoundIndex();
native bool VSH_IsSaxtonHaleModeEnabled();
native int FF2_GetBossUserId(int boss = 0);
native bool FF2_GetBossSpecial(int boss = 0, char[] buffer, int bufferLength, int bossMeaning = 0);
native bool FF2_IsFF2Enabled();

void Bots_MarkOptionalNatives()
{
	MarkNativeAsOptional("VSH_GetSaxtonHaleUserId");
	MarkNativeAsOptional("VSH_GetSpecialRoundIndex");
	MarkNativeAsOptional("VSH_IsSaxtonHaleModeEnabled");
	MarkNativeAsOptional("FF2_GetBossUserId");
	MarkNativeAsOptional("FF2_GetBossSpecial");
	MarkNativeAsOptional("FF2_IsFF2Enabled");
}

static bool Bots_HasNative(const char[] name)
{
	return GetFeatureStatus(FeatureType_Native, name) == FeatureStatus_Available;
}

void Bots_Init()
{
	HookEvent("player_spawn", Event_BotSpawn, EventHookMode_Post);
}

void Bots_OnMapStart()
{
	for (int i = 0; i < sizeof(g_sRandomNames); i++)
	{
		g_sRandomNames[i][0] = '\0';
	}
	if (!g_bApi)
	{
		return;
	}
	StringMap query = new StringMap();
	query.SetString("count", "33");
	TitanAPI_Get("/players/random-names", query, OnRandomNames, 0, 3600);
	delete query;
}

public void OnRandomNames(int status, JSON body, const char[] error, any data)
{
	if (status != 200 || body == null)
	{
		return;
	}
	JSONArray items = view_as<JSONArray>(view_as<JSONObject>(body).Get("items"));
	if (items == null)
	{
		return;
	}
	for (int i = 0; i < items.Length && i < sizeof(g_sRandomNames); i++)
	{
		items.GetString(i, g_sRandomNames[i], sizeof(g_sRandomNames[]));
		TitanAPI_SanitizeRemoteText(g_sRandomNames[i], sizeof(g_sRandomNames[]));
	}
	delete items;
}

public void Event_BotSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && IsClientInGame(client) && IsFakeClient(client) && !IsClientSourceTV(client) && Chat_IsNotBotMode())
	{
		Bots_UpdateName(client);
	}
}

static void Bots_UpdateName(int client)
{
	if (Chat_IsDodgeball())
	{
		SetClientInfo(client, "name", "Dodgeball Coach");
		return;
	}
	int userid = GetClientUserId(client);
	if (Bots_HasNative("VSH_IsSaxtonHaleModeEnabled") && VSH_IsSaxtonHaleModeEnabled() && VSH_GetSaxtonHaleUserId() == userid)
	{
		static const char bosses[][] = { "Saxton Hale", "Vagineer", "Horseless Headless Horsemann Jr.", "Christian Brutal Sniper", "Easter Bunny" };
		int index = VSH_GetSpecialRoundIndex();
		if (index >= 0 && index < sizeof(bosses))
		{
			SetClientInfo(client, "name", bosses[index]);
		}
		return;
	}
	if (Bots_HasNative("FF2_IsFF2Enabled") && FF2_IsFF2Enabled() && FF2_GetBossUserId(0) == userid)
	{
		char boss[64];
		if (FF2_GetBossSpecial(0, boss, sizeof(boss)))
		{
			SetClientInfo(client, "name", boss);
		}
		return;
	}
	if (g_sRandomNames[client][0] != '\0')
	{
		SetClientInfo(client, "name", g_sRandomNames[client]);
		return;
	}
	static const char classes[][] = { "Unknown", "Scout", "Sniper", "Soldier", "Demoman", "Medic", "Heavy", "Pyro", "Spy", "Engineer" };
	int cls = view_as<int>(TF2_GetPlayerClass(client));
	SetClientInfo(client, "name", classes[cls >= 0 && cls < sizeof(classes) ? cls : 0]);
}
