// Shared state of titan-economy: library flags, cvars and the per-client cache
// of snapshot values (read in OnPlayerLoaded / OnPlayerSectionUpdated only,
// never on hot paths, §4.6).

#define ECON_OWNER "economy"
#define ECON_FUN_COOLDOWN 5.0

bool g_bApi;
bool g_bLaw;
bool g_bHud;

ConVar g_cvServerType;

// ---- per-client cache (snapshot + display state) ----
bool g_bLoaded[MAXPLAYERS + 1];
/** The shown level (snapshot `profile.level`): since the last rebirth (include/titan/level.inc). */
int g_iLevel[MAXPLAYERS + 1];
/** Lifetime XP (snapshot `profile.score`). */
int g_iScore[MAXPLAYERS + 1];
/** Rebirths (`profile.rebirth.count`), the XP they used (`spentXp`) and the career XP multiplier x100. */
int g_iRebirths[MAXPLAYERS + 1];
int g_iSpentXp[MAXPLAYERS + 1];
int g_iRebirthPct[MAXPLAYERS + 1];
/** Shown level the next rebirth needs (`profile.rebirth.nextLevel`, else the level.inc mirror). */
int g_iRebirthNext[MAXPLAYERS + 1];
/** Snapshot `profile.rebirth.lifetimeLevel` (0 until read). */
int g_iLifetimeLevel[MAXPLAYERS + 1];
/** Season level (`season.level`, 0 = none yet, include/titan/level.inc) and its season number. */
int g_iSeason[MAXPLAYERS + 1];
int g_iSeasonNumber[MAXPLAYERS + 1];
/** Supercharge (#319): seconds played before this connection, and the tier the player knows of. */
#define SUPER_NOT_LOOKED -2
int g_iSuperCarried[MAXPLAYERS + 1];
int g_iSuperTold[MAXPLAYERS + 1] = { SUPER_NOT_LOOKED, ... };
/** Mission XP the server still pays today (`limits.missionXpLeft`, base milli-XP), good until `resetsAt` (0 = not known, #2943). */
int g_iMissionXpLeft[MAXPLAYERS + 1];
int g_iMissionXpReset[MAXPLAYERS + 1];
int g_iCredits[MAXPLAYERS + 1];
int g_iGems[MAXPLAYERS + 1];
int g_iLucky[MAXPLAYERS + 1];
bool g_bWalletKnown[MAXPLAYERS + 1];

/** gameSettings: dropXp / dropGems / dropLucky (legacy iCenterPanel_*), levelUpNotifications, levelUpSounds, … */
int g_iDropXp[MAXPLAYERS + 1];
int g_iDropGems[MAXPLAYERS + 1];
int g_iDropLucky[MAXPLAYERS + 1];
int g_iLevelUpMode[MAXPLAYERS + 1];
bool g_bLevelUpSounds[MAXPLAYERS + 1];
bool g_bRoundNotify[MAXPLAYERS + 1];
bool g_bItemNotify[MAXPLAYERS + 1];
bool g_bAutoConvert[MAXPLAYERS + 1];

/** Display estimate (milli-XP) since the round started. */
int g_iRoundXpMilli[MAXPLAYERS + 1];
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
	g_iRebirths[client] = 0;
	g_iSpentXp[client] = 0;
	g_iRebirthPct[client] = 100;
	g_iRebirthNext[client] = TITAN_REBIRTH_LEVELS[0];
	g_iLifetimeLevel[client] = 0;
	g_iSeason[client] = 0;
	g_iSeasonNumber[client] = 0;
	g_iSuperCarried[client] = 0;
	g_iSuperTold[client] = SUPER_NOT_LOOKED;
	g_iMissionXpLeft[client] = 0;
	g_iMissionXpReset[client] = 0;
	g_iCredits[client] = 0;
	g_iGems[client] = 0;
	g_iLucky[client] = 0;
	g_bWalletKnown[client] = false;
	g_iDropXp[client] = 1;
	g_iDropGems[client] = 1;
	g_iDropLucky[client] = 1;
	g_iLevelUpMode[client] = 1;
	g_bLevelUpSounds[client] = true;
	g_bRoundNotify[client] = true;
	g_bItemNotify[client] = true;
	g_bAutoConvert[client] = false;
	g_iRoundXpMilli[client] = 0;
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
	TitanLevel_ReadRebirth(client, g_iRebirths[client], g_iSpentXp[client], g_iRebirthPct[client]);
	g_iLifetimeLevel[client] = TitanAPI_GetInt(client, "profile.rebirth.lifetimeLevel", value) ? value : 0;
	g_iRebirthNext[client] = TitanAPI_GetInt(client, "profile.rebirth.nextLevel", value) && value > 0
		? value
		: TITAN_REBIRTH_LEVELS[TitanLevel_RuleIndex(g_iRebirths[client] + 1)];
	g_iSuperCarried[client] = TitanSupercharge_Carried(client);
}

/**
 * Season level from the `season` section (hot on every XP grant). With
 * `announce`, a rise within the same season gets the season level-up line
 * (LevelUp_OnSeasonLevel); the first season XP and a new season get none.
 */
void Player_CacheSeason(int client, bool announce)
{
	int season = TitanLevel_ReadSeason(client);
	int number = 0;
	TitanAPI_GetInt(client, "season.number", number);
	int from = g_iSeason[client];
	bool sameSeason = number == g_iSeasonNumber[client];
	g_iSeason[client] = season;
	g_iSeasonNumber[client] = number;
	if (announce && sameSeason && from > 0 && season > from)
	{
		LevelUp_OnSeasonLevel(client, season);
	}
}

/**
 * Lifetime level, for unlocks and every other gate (TitanEconomy_GetLevel): the
 * level of all XP ever earned. Without a rebirth it is the shown level.
 */
int Economy_LifetimeLevel(int client)
{
	if (g_iRebirths[client] <= 0)
	{
		return g_iLevel[client];
	}
	// profile.score is hot; the snapshot's lifetimeLevel only moves on a full refresh.
	int level = TitanLevel_FromXp(g_iScore[client]);
	return level > g_iLifetimeLevel[client] ? level : g_iLifetimeLevel[client];
}

/** What is left of the day's mission XP (hot on every mission award). An older API sends none. */
void Player_CacheLimits(int client)
{
	int left, reset;
	if (TitanAPI_GetInt(client, "limits.missionXpLeft", left) && TitanAPI_GetInt(client, "limits.resetsAt", reset))
	{
		g_iMissionXpLeft[client] = left;
		g_iMissionXpReset[client] = reset;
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
	if (TitanAPI_GetSetting(client, "levelUpSounds", value))
	{
		g_bLevelUpSounds[client] = value != 0;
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
	Player_CacheSeason(client, false);
	Player_CacheLimits(client);
	Player_CacheSettings(client);
	Wallet_Snapshot(client);
}

/** Human, in game, not SourceTV/replay. */
bool Economy_IsHuman(int client)
{
	return Titan_IsValidClient(client, false);
}
