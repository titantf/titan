// titan-effects: snapshot cache (legacy Client_EquipLoadout / Client_SetupLoadouts
// globals, now filled from the `loadout` and `settings` sections).

void Cache_Reset(int client)
{
	g_Settings[client].mute = false;
	g_Settings[client].installed = false;
	g_Settings[client].itemNotifications = true;
	g_Settings[client].hideSprays = false;
	g_Settings[client].lowPerformance = false;
	g_Settings[client].choseLowPerformance = false;
	g_Settings[client].contentOff = false;
	Paint_Reset(client);
	g_Settings[client].seasonalMusic = false; // until the settings say otherwise: some players turned it off
	g_Settings[client].entranceThemes = false; // the same
	g_Settings[client].roundStartMusic = false; // the same
	g_Settings[client].roundEndMusic = false; // the same (#5068)
	g_Settings[client].music = false; // the same (#218)
	g_Settings[client].mentionSounds = false; // the same (#2013)
	g_Settings[client].mentionVolume = 1.0;
	g_Settings[client].volume = 1.0;
	for (int i = 0; i < EFFECT_SLOTS; i++)
	{
		g_sEmote[client][i][0] = '\0';
		g_sEmoteLabel[client][i][0] = '\0';
		g_sSpray[client][i][0] = '\0';
		g_sSprayLabel[client][i][0] = '\0';
		g_sBattleCall[client][i][0] = '\0';
		g_sBattleCallLabel[client][i][0] = '\0';
		g_sRem[client][i][0] = '\0';
		g_sRemName[client][i][0] = '\0';
		g_sRemQuality[client][i][0] = '\0';
	}
	g_sMedicCry[client][0] = '\0';
	g_sMentionSound[client][0] = '\0';
	g_sTaunt[client][0] = '\0';
	g_sUbercharge[client][0] = '\0';
	g_sDeathCry[client][0] = '\0';
	g_sTrail[client][0] = '\0';
	g_sAfkSprite[client][0] = '\0';
	g_sDispenserTheme[client][0] = '\0';
	g_fDispenserLength[client] = 0.0;
	g_sDispenserName[client][0] = '\0';
	g_sDispenserQuality[client][0] = '\0';
	g_sSpawnMusic[client][0] = '\0';
	g_fSpawnMusicLength[client] = 0.0;
	g_sSpawnMusicName[client][0] = '\0';
	g_sSpawnMusicQuality[client][0] = '\0';
	g_sUpgradeMusic[client][0] = '\0';
	g_fUpgradeMusicLength[client] = 0.0;
	g_sUpgradeMusicName[client][0] = '\0';
	g_sUpgradeMusicQuality[client][0] = '\0';
	g_sEntranceTheme[client][0] = '\0';
	g_fEntranceThemeLength[client] = 0.0;
	g_sSpraySound[client][0] = '\0';
	g_sRoundStartMusic[client][0] = '\0';
	g_fRoundStartMusicLength[client] = 0.0;
	g_sRoundStartMusicName[client][0] = '\0';
	g_sRoundStartMusicQuality[client][0] = '\0';
	g_sRoundMusic[client][0] = '\0';
	g_fRoundMusicLength[client] = 0.0;
	g_sRoundMusicName[client][0] = '\0';
	g_sRoundMusicQuality[client][0] = '\0';
	g_iBackbling[client] = -1;
	Visible_Reset(client);
}

/** A looping music function, "<sound>,<loop length in seconds>". */
static void Cache_Music(int client, const char[] key, char[] sound, float &length, char[] name, char[] quality)
{
	char music[EFFECT_FN_LEN];
	if (Cache_SlotString(client, key, "function", music, sizeof(music)))
	{
		char parts[2][EFFECT_FN_LEN];
		ExplodeString(music, ",", parts, sizeof(parts), sizeof(parts[]));
		strcopy(sound, EFFECT_FN_LEN, parts[0]);
		length = StringToFloat(parts[1]);
		Cache_SlotString(client, key, "name", name, EFFECT_NAME_LEN);
		Cache_SlotString(client, key, "quality", quality, 32);
	}
}

/** The file of a slot whose items are listed in stocksounds.sp. */
static void Cache_StockSound(int client, const char[] key, char[] file, float &length)
{
	char itemFunction[EFFECT_FN_LEN];
	if (Cache_SlotString(client, key, "function", itemFunction, sizeof(itemFunction)))
	{
		StockSound_Find(key, itemFunction, file, EFFECT_FN_LEN, length);
	}
}

/** `loadout.slots.<key>.<field>`; "" when the slot is empty (legacy "None"). */
bool Cache_SlotString(int client, const char[] key, const char[] field, char[] out, int maxlen)
{
	char path[96];
	Format(path, sizeof(path), "loadout.slots.%s.%s", key, field);
	if (!TitanAPI_GetString(client, path, out, maxlen) || StrEqual(out, "None"))
	{
		out[0] = '\0';
		return false;
	}
	return out[0] != '\0';
}

static void Cache_SlotLabel(int client, const char[] key, char[] out, int maxlen)
{
	char name[EFFECT_NAME_LEN];
	char quality[32];
	Cache_SlotString(client, key, "name", name, sizeof(name));
	Cache_SlotString(client, key, "quality", quality, sizeof(quality));
	Effects_ItemLabel(quality, name, out, maxlen);
}

static bool Cache_Setting(int client, const char[] key, bool fallback)
{
	int value;
	return TitanAPI_GetSetting(client, key, value) ? value != 0 : fallback;
}

/** A volume setting in percent, as 0.0 to 1.0; full when it is not set. */
static float Cache_Volume(int client, const char[] key)
{
	int volume;
	if (!TitanAPI_GetSetting(client, key, volume) || volume > 100)
	{
		return 1.0;
	}
	return volume < 0 ? 0.0 : float(volume) / 100.0;
}

void Cache_Load(int client)
{
	if (!g_bApi || !Effects_IsHuman(client))
	{
		return;
	}
	Cache_Reset(client);

	g_Settings[client].mute = Cache_Setting(client, "mute", false);
	g_Settings[client].installed = Cache_Setting(client, "installed", false);
	g_Settings[client].itemNotifications = Cache_Setting(client, "itemNotifications", true);
	g_Settings[client].hideSprays = Cache_Setting(client, "hideSprays", false);
	g_Settings[client].lowPerformance = Titan_IsLowPerformance(client);
	g_Settings[client].choseLowPerformance = Titan_ChoseLowPerformance(client);
	g_Settings[client].contentOff = Titan_IsContentOff(client);
	g_Settings[client].seasonalMusic = Cache_Setting(client, "seasonalMusic", true);
	g_Settings[client].entranceThemes = Cache_Setting(client, "entranceThemes", true);
	g_Settings[client].roundStartMusic = Cache_Setting(client, "roundStartMusic", true);
	g_Settings[client].roundEndMusic = Cache_Setting(client, "roundEndMusic", true);
	g_Settings[client].music = Cache_Setting(client, "music", true);
	g_Settings[client].mentionSounds = Cache_Setting(client, "mentionSounds", true);
	g_Settings[client].mentionVolume = Cache_Volume(client, "mentionSoundVolume");
	g_Settings[client].volume = Cache_Volume(client, "volume");

	char key[32];
	for (int i = 0; i < EFFECT_SLOTS; i++)
	{
		Format(key, sizeof(key), "emote%d", i + 1);
		if (Cache_SlotString(client, key, "function", g_sEmote[client][i], EFFECT_FN_LEN))
		{
			Cache_SlotLabel(client, key, g_sEmoteLabel[client][i], EFFECT_NAME_LEN);
		}
		Format(key, sizeof(key), "spray%d", i + 1);
		if (Cache_SlotString(client, key, "function", g_sSpray[client][i], EFFECT_FN_LEN))
		{
			Cache_SlotLabel(client, key, g_sSprayLabel[client][i], EFFECT_NAME_LEN);
		}
		Format(key, sizeof(key), "battlecall%d", i + 1);
		if (Cache_SlotString(client, key, "function", g_sBattleCall[client][i], EFFECT_FN_LEN))
		{
			Cache_SlotLabel(client, key, g_sBattleCallLabel[client][i], EFFECT_NAME_LEN);
		}
		Format(key, sizeof(key), "rem%d", i + 1);
		if (Cache_SlotString(client, key, "function", g_sRem[client][i], EFFECT_FN_LEN))
		{
			Cache_SlotString(client, key, "name", g_sRemName[client][i], EFFECT_NAME_LEN);
			Cache_SlotString(client, key, "quality", g_sRemQuality[client][i], 32);
		}
	}
	Cache_SlotString(client, "mediccry", "function", g_sMedicCry[client], EFFECT_FN_LEN);
	MentionSound_Load(client);
	Cache_SlotString(client, "taunt", "function", g_sTaunt[client], EFFECT_FN_LEN);
	Cache_SlotString(client, "ubercharge", "function", g_sUbercharge[client], EFFECT_FN_LEN);
	Cache_SlotString(client, "deathcry", "function", g_sDeathCry[client], EFFECT_FN_LEN);
	Cache_SlotString(client, "trail", "function", g_sTrail[client], PLATFORM_MAX_PATH);
	Cache_SlotString(client, "trail", "paint", g_sTrailPaint[client], sizeof(g_sTrailPaint[]));
	Cache_SlotString(client, "backbling", "paint", g_sBackblingPaint[client], sizeof(g_sBackblingPaint[]));
	Cache_SlotString(client, "afksprite", "function", g_sAfkSprite[client], EFFECT_FN_LEN);
	EmoteUnusual_Reload(client);

	Cache_Music(client, "dispenser", g_sDispenserTheme[client], g_fDispenserLength[client],
		g_sDispenserName[client], g_sDispenserQuality[client]);
	Cache_Music(client, "spawnmusic", g_sSpawnMusic[client], g_fSpawnMusicLength[client],
		g_sSpawnMusicName[client], g_sSpawnMusicQuality[client]);
	Cache_Music(client, "upgrademusic", g_sUpgradeMusic[client], g_fUpgradeMusicLength[client],
		g_sUpgradeMusicName[client], g_sUpgradeMusicQuality[client]);
	Cache_StockSound(client, "entrancetheme", g_sEntranceTheme[client], g_fEntranceThemeLength[client]);
	float sprayLength; // only a theme needs its length
	Cache_StockSound(client, "spraysound", g_sSpraySound[client], sprayLength);
	Cache_StockSound(client, "roundstartmusic", g_sRoundStartMusic[client], g_fRoundStartMusicLength[client]);
	Cache_SlotString(client, "roundstartmusic", "name", g_sRoundStartMusicName[client], EFFECT_NAME_LEN);
	Cache_SlotString(client, "roundstartmusic", "quality", g_sRoundStartMusicQuality[client], 32);
	Cache_StockSound(client, "roundmusic", g_sRoundMusic[client], g_fRoundMusicLength[client]);
	Cache_SlotString(client, "roundmusic", "name", g_sRoundMusicName[client], EFFECT_NAME_LEN);
	Cache_SlotString(client, "roundmusic", "quality", g_sRoundMusicQuality[client], 32);
	char backbling[EFFECT_FN_LEN], backblingName[EFFECT_NAME_LEN];
	Cache_SlotString(client, "backbling", "function", backbling, sizeof(backbling));
	Cache_SlotString(client, "backbling", "name", backblingName, sizeof(backblingName));
	g_iBackbling[client] = Backbling_FromSlot(client, backbling, backblingName);
	Worn_Note(client);
}
