// titan-hud: snapshot cache. Values are read from titan-api only when the
// player loads or a section they depend on changes (hot patches included):
// - profile: score, level, plus.active, description (legacy g_sStatus) and
//   title.name, the equipped title shown after the level and above the head,
//   with title.color for the text over the head (#945, overhead.sp); a class
//   with a title of its own has it in title.classes (#6957), read again when
//   the player spawns as another class;
// - season: the season level after the level (#914), live on every XP grant;
// - settings: levelHud, levelHudAnimation, levelHudPercent, levelHudTitle,
//   levelHudX, levelHudY, logo, targetHud, targetHudSpawn, spectators, sidePanel, panelMode, panelInterval;
// - plus: targetHudStatus (#372) and targetHudColor, RRGGBB or RRGGBBAA (legacy g_sCustomTargetHud,
//   titan/hud.sp:362);
// - loadout: the badge slot shown on the target HUD, the Hud Title and the
//   Death Card (item-cards.sp).

void Cache_Load(int client)
{
	if (!g_bApi || !Hud_IsHuman(client))
	{
		return;
	}
	Cache_Profile(client, false);
	g_Cache[client].season = TitanLevel_ReadSeason(client);
	Cache_Settings(client);
	Cache_Plus(client);
	Cache_Loadout(client);
	g_Cache[client].loaded = true;
}

void Cache_OnSection(int client, const char[] section)
{
	if (!g_bApi || !Hud_IsHuman(client))
	{
		return;
	}
	if (StrEqual(section, "profile"))
	{
		Cache_Profile(client, true);
		Overhead_Update(client);
	}
	else if (StrEqual(section, "season"))
	{
		g_Cache[client].season = TitanLevel_ReadSeason(client);
	}
	else if (StrEqual(section, "settings"))
	{
		Cache_Settings(client);
	}
	else if (StrEqual(section, "plus"))
	{
		Cache_Plus(client);
	}
	else if (StrEqual(section, "loadout"))
	{
		Cache_Loadout(client);
	}
}

/** Refresh the title once the client is fully in (the snapshot may land first). */
public void OnClientPostAdminCheck(int client)
{
	if (Hud_IsHuman(client))
	{
		Cache_Title(client);
		Overhead_Update(client);
	}
}

/** player_spawn: another class can have another title (#6957). Overhead_OnSpawn draws it. */
void Cache_OnSpawn(int client)
{
	if (g_bApi && g_Cache[client].titleClass != view_as<int>(TF2_GetPlayerClass(client)))
	{
		Cache_Title(client);
	}
}

/**
 * The title with its look and effect: the one the player's class has of its
 * own (#6957), else the shared one. A name that is there is the answer, also
 * when it is empty; an older API sends none.
 */
void Cache_Title(int client)
{
	int classType = view_as<int>(TF2_GetPlayerClass(client));
	char path[TITLE_PATH_LEN], own[8];
	Hud_TitlePath(classType, "name", path, sizeof(path));
	g_Cache[client].titleClass = classType;
	g_Cache[client].titleFrom = classType > 0 && TitanAPI_GetString(client, path, own, sizeof(own)) ? classType : 0;
	Hud_FormatRanks(client, g_Cache[client].ranks, sizeof(HudCache::ranks));
	Overhead_LoadTitle(client);
	Unusual_LoadTitle(client);
}

void Cache_Profile(int client, bool trackGain)
{
	int score = 0;
	int level = 1;
	bool plus = false;
	TitanAPI_GetInt(client, "profile.score", score);
	TitanAPI_GetInt(client, "profile.level", level);
	TitanAPI_GetBool(client, "profile.plus.active", plus);
	// Legacy g_flLastXP: the gain shown next to the bar until the next 3.5 s reset.
	// With titan-economy the gain arrives live (TitanHud_AddLevelXp); the same XP
	// reaching the profile later is not shown twice.
	if (trackGain && !g_bLiveXp && g_Cache[client].loaded && score > g_Cache[client].score)
	{
		g_Cache[client].lastXp += score - g_Cache[client].score;
	}
	g_Cache[client].score = score;
	g_Cache[client].level = level < 1 ? 1 : level;
	g_Cache[client].plus = plus;
	Cache_Title(client);
	int rebirths, spentXp, boostPct;
	TitanLevel_ReadRebirth(client, rebirths, spentXp, boostPct);
	g_Cache[client].spentXp = spentXp;
	g_Cache[client].carried = TitanSupercharge_Carried(client);
	Cache_AdminBadge(client);
	char status[128];
	if (TitanAPI_GetString(client, "profile.description", status, sizeof(status)))
	{
		TitanAPI_SanitizeRemoteText(status, sizeof(status));
		strcopy(g_Cache[client].status, sizeof(HudCache::status), status);
	}
}

/** profile.adminBadge (#1164): rank name ("" = no badge) and level. */
void Cache_AdminBadge(int client)
{
	char rank[16], rankName[24];
	int level;
	g_Cache[client].adminRankName[0] = '\0';
	g_Cache[client].adminLevel = 0;
	if (TitanAPI_GetString(client, "profile.adminBadge.rank", rank, sizeof(rank)) && rank[0] != '\0'
		&& TitanAPI_GetString(client, "profile.adminBadge.rankName", rankName, sizeof(rankName)) && rankName[0] != '\0')
	{
		TitanAPI_SanitizeRemoteText(rankName, sizeof(rankName));
		strcopy(g_Cache[client].adminRankName, sizeof(HudCache::adminRankName), rankName);
		if (TitanAPI_GetInt(client, "profile.adminBadge.level", level) && level > 0)
		{
			g_Cache[client].adminLevel = level;
		}
	}
}

void Cache_Settings(int client)
{
	int value;
	if (TitanAPI_GetSetting(client, "levelHud", value))
	{
		g_Cache[client].levelHud = value;
	}
	if (TitanAPI_GetSetting(client, "levelHudAnimation", value))
	{
		g_Cache[client].levelHudAnimation = value;
	}
	if (TitanAPI_GetSetting(client, "levelHudPercent", value))
	{
		g_Cache[client].levelHudPercent = value != 0;
	}
	if (TitanAPI_GetSetting(client, "levelHudTitle", value))
	{
		g_Cache[client].levelHudTitle = value != 0;
	}
	if (TitanAPI_GetSetting(client, "levelHudX", value))
	{
		g_Cache[client].levelHudX = value;
	}
	if (TitanAPI_GetSetting(client, "levelHudY", value))
	{
		g_Cache[client].levelHudY = value;
	}
	if (TitanAPI_GetSetting(client, "logo", value))
	{
		Logo_Set(client, value != 0);
	}
	if (TitanAPI_GetSetting(client, "hideEffects", value))
	{
		if (value != 0 && !g_Cache[client].hideEffects)
		{
			Unusual_HideFrom(client);
		}
		g_Cache[client].hideEffects = value != 0;
	}
	if (TitanAPI_GetSetting(client, "targetHud", value))
	{
		g_Cache[client].targetHud = value != 0;
	}
	if (TitanAPI_GetSetting(client, "targetHudSpawn", value))
	{
		g_Cache[client].targetHudSpawn = value != 0;
	}
	if (TitanAPI_GetSetting(client, "sidePanel", value))
	{
		g_Cache[client].panelAuto = value != 0;
	}
	if (TitanAPI_GetSetting(client, "spectators", value))
	{
		g_Cache[client].spectators = value;
	}
	if (TitanAPI_GetSetting(client, "panelMode", value))
	{
		g_Cache[client].panelMode = value;
	}
	if (TitanAPI_GetSetting(client, "panelInterval", value) && value >= 5)
	{
		g_Cache[client].panelInterval = value;
	}
}

/** plus.targetHudStatus (#372): the label of the pick, "" for the worn title or an API without it. */
static void Cache_HudStatus(int client)
{
	int value;
	g_Cache[client].hudStatus[0] = '\0';
	int def = TitanSettings_Find("targetHudStatus");
	if (def == -1 || !TitanAPI_GetInt(client, "plus.targetHudStatus", value) || value == 0)
	{
		return;
	}
	int row = TitanSettings_OptionRow(def, value);
	if (row != -1)
	{
		strcopy(g_Cache[client].hudStatus, sizeof(HudCache::hudStatus), g_TitanSettingOptions[row].label);
	}
}

void Cache_Plus(int client)
{
	char hex[16];
	Cache_HudStatus(client);
	g_Cache[client].hudColor = false;
	if (!TitanAPI_GetString(client, "plus.targetHudColor", hex, sizeof(hex)) || hex[0] == '\0')
	{
		return;
	}
	// RRGGBBAA: the last two digits are the target HUD opacity (#106).
	int alpha = 255;
	if (strlen(hex) == 8)
	{
		if (StringToIntEx(hex[6], alpha, 16) != 2)
		{
			return;
		}
		hex[6] = '\0';
	}
	int color = 0;
	if (StringToIntEx(hex, color, 16) != strlen(hex))
	{
		return;
	}
	g_Cache[client].hudR = (color >> 16) & 0xFF;
	g_Cache[client].hudG = (color >> 8) & 0xFF;
	g_Cache[client].hudB = color & 0xFF;
	g_Cache[client].hudA = alpha & 0xFF;
	g_Cache[client].hudColor = true;
}

void Cache_Loadout(int client)
{
	Cards_Load(client);
	BTitle_Load(client);
	char name[64], quality[32];
	g_Cache[client].badge[0] = '\0';
	if (!TitanAPI_GetString(client, "loadout.slots.badge.name", name, sizeof(name))
		|| name[0] == '\0' || StrEqual(name, "None"))
	{
		return;
	}
	TitanAPI_GetString(client, "loadout.slots.badge.quality", quality, sizeof(quality));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	TitanAPI_SanitizeRemoteText(quality, sizeof(quality));
	Format(g_Cache[client].badge, sizeof(HudCache::badge), "%s %s", quality, name);
}

public Action Timer_ResetLastXp(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		g_Cache[client].lastXp = 0;
		g_Cache[client].lastXpMilli = 0;
	}
	return Plugin_Continue;
}
