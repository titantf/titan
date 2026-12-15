// titan-hud: snapshot cache. Values are read from titan-api only when the
// player loads or a section they depend on changes (hot patches included):
// - profile: score, level, plus.active, description (legacy g_sStatus);
// - settings: levelHud, levelHudAnimation, levelHudPercent, targetHud,
//   targetHudSpawn, spectators;
// - plus: targetHudColor (legacy g_sCustomTargetHud, titan/hud.sp:362);
// - loadout: the badge slot shown on the target HUD, the Hud Title and the
//   Death Card (item-cards.sp).

void Cache_Load(int client)
{
	if (!g_bApi || !Hud_IsHuman(client))
	{
		return;
	}
	Cache_Profile(client, false);
	Cache_Settings(client);
	Cache_Plus(client);
	Cache_Loadout(client);
	Cache_Ranks(client);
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
		Cache_Ranks(client);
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

/** Admin flags arrive after the snapshot (titan-admin): refresh the rank text. */
public void OnClientPostAdminCheck(int client)
{
	if (Hud_IsHuman(client))
	{
		Cache_Ranks(client);
	}
}

void Cache_Ranks(int client)
{
	Hud_FormatRanks(client, g_Cache[client].ranks, sizeof(HudCache::ranks));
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
	char status[128];
	if (TitanAPI_GetString(client, "profile.description", status, sizeof(status)))
	{
		TitanAPI_SanitizeRemoteText(status, sizeof(status));
		strcopy(g_Cache[client].status, sizeof(HudCache::status), status);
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
	if (TitanAPI_GetSetting(client, "targetHud", value))
	{
		g_Cache[client].targetHud = value != 0;
	}
	if (TitanAPI_GetSetting(client, "targetHudSpawn", value))
	{
		g_Cache[client].targetHudSpawn = value != 0;
	}
	if (TitanAPI_GetSetting(client, "spectators", value))
	{
		g_Cache[client].spectators = value;
	}
}

void Cache_Plus(int client)
{
	char hex[16];
	g_Cache[client].hudColor = false;
	if (!TitanAPI_GetString(client, "plus.targetHudColor", hex, sizeof(hex)) || hex[0] == '\0')
	{
		return;
	}
	int color = 0;
	if (StringToIntEx(hex, color, 16) != strlen(hex))
	{
		return;
	}
	g_Cache[client].hudR = (color >> 16) & 0xFF;
	g_Cache[client].hudG = (color >> 8) & 0xFF;
	g_Cache[client].hudB = color & 0xFF;
	g_Cache[client].hudColor = true;
}

void Cache_Loadout(int client)
{
	Cards_Load(client);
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
