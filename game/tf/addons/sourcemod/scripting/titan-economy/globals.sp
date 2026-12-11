// Shared state of titan-economy: library flags, cvars and the per-client cache
// of snapshot values (read in OnPlayerLoaded / OnPlayerSectionUpdated only,
// never on hot paths, §4.6).

#define ECON_OWNER "economy"
#define ECON_FUN_COOLDOWN 5.0

bool g_bApi;
bool g_bLaw;
bool g_bHud;
bool g_bIdle;

ConVar g_cvServerType;

// ---- per-client cache (snapshot + display state) ----
bool g_bLoaded[MAXPLAYERS + 1];
int g_iLevel[MAXPLAYERS + 1];
int g_iScore[MAXPLAYERS + 1];
int g_iCredits[MAXPLAYERS + 1];
int g_iGems[MAXPLAYERS + 1];
int g_iLucky[MAXPLAYERS + 1];
bool g_bWalletKnown[MAXPLAYERS + 1];

/** gameSettings: dropXp / dropGems / dropLucky (legacy iCenterPanel_*), levelUpNotifications, … */
int g_iDropXp[MAXPLAYERS + 1];
int g_iDropGems[MAXPLAYERS + 1];
int g_iDropLucky[MAXPLAYERS + 1];
int g_iLevelUpMode[MAXPLAYERS + 1];
bool g_bRoundNotify[MAXPLAYERS + 1];
bool g_bItemNotify[MAXPLAYERS + 1];
bool g_bAutoConvert[MAXPLAYERS + 1];

/** Display estimates (milli-XP) since the round started / in the last 3.5 s. */
int g_iRoundXpMilli[MAXPLAYERS + 1];
int g_iLastXpMilli[MAXPLAYERS + 1];
float g_flLastFunCommand[MAXPLAYERS + 1];

/** Legacy `sm_servertype` (owned by the server plugins); "" when absent. */
void Economy_GetServerType(char[] out, int maxlen)
{
	if (g_cvServerType == null)
	{
		g_cvServerType = FindConVar("sm_servertype");
	}
	if (g_cvServerType == null)
	{
		out[0] = '\0';
		return;
	}
	g_cvServerType.GetString(out, maxlen);
}

void Player_Reset(int client)
{
	g_bLoaded[client] = false;
	g_iLevel[client] = 1;
	g_iScore[client] = 0;
	g_iCredits[client] = 0;
	g_iGems[client] = 0;
	g_iLucky[client] = 0;
	g_bWalletKnown[client] = false;
	g_iDropXp[client] = 1;
	g_iDropGems[client] = 1;
	g_iDropLucky[client] = 1;
	g_iLevelUpMode[client] = 1;
	g_bRoundNotify[client] = true;
	g_bItemNotify[client] = true;
	g_bAutoConvert[client] = false;
	g_iRoundXpMilli[client] = 0;
	g_iLastXpMilli[client] = 0;
	g_flLastFunCommand[client] = 0.0;
}

void Player_CacheProfile(int client)
{
	int value;
	if (TitanAPI_GetInt(client, "profile.level", value))
	{
		g_iLevel[client] = value < 1 ? 1 : value;
	}
	if (TitanAPI_GetInt(client, "profile.score", value))
	{
		g_iScore[client] = value;
	}
}

void Player_CacheSettings(int client)
{
	int value;
	if (TitanAPI_GetSetting(client, "dropXp", value))
	{
		g_iDropXp[client] = value;
	}
	if (TitanAPI_GetSetting(client, "dropGems", value))
	{
		g_iDropGems[client] = value;
	}
	if (TitanAPI_GetSetting(client, "dropLucky", value))
	{
		g_iDropLucky[client] = value;
	}
	if (TitanAPI_GetSetting(client, "levelUpNotifications", value))
	{
		g_iLevelUpMode[client] = value;
	}
	if (TitanAPI_GetSetting(client, "roundNotifications", value))
	{
		g_bRoundNotify[client] = value != 0;
	}
	if (TitanAPI_GetSetting(client, "itemNotifications", value))
	{
		g_bItemNotify[client] = value != 0;
	}
	if (TitanAPI_GetSetting(client, "autoConvert", value))
	{
		g_bAutoConvert[client] = value != 0;
	}
}

void Player_Cache(int client)
{
	if (!g_bApi || client <= 0 || client > MaxClients || !IsClientInGame(client) || IsFakeClient(client))
	{
		return;
	}
	g_bLoaded[client] = true;
	Player_CacheProfile(client);
	Player_CacheSettings(client);
	Wallet_Snapshot(client);
}

/** Human, in game, not SourceTV/replay. */
bool Economy_IsHuman(int client)
{
	return Titan_IsValidClient(client, false);
}
