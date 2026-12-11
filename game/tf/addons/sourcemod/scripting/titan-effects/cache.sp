// titan-effects: snapshot cache (legacy Client_EquipLoadout / Client_SetupLoadouts
// globals, now filled from the `loadout` and `settings` sections).

void Cache_Reset(int client)
{
	g_Settings[client].mute = false;
	g_Settings[client].installed = false;
	g_Settings[client].itemNotifications = true;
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
	g_sTaunt[client][0] = '\0';
	g_sUbercharge[client][0] = '\0';
	g_sDeathCry[client][0] = '\0';
	g_sTrail[client][0] = '\0';
	g_sDispenserTheme[client][0] = '\0';
	g_fDispenserLength[client] = 0.0;
	g_sDispenserName[client][0] = '\0';
	g_sDispenserQuality[client][0] = '\0';
}

/** `loadout.slots.<key>.<field>`; "" when the slot is empty (legacy "None"). */
static bool Cache_SlotString(int client, const char[] key, const char[] field, char[] out, int maxlen)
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
	int volume = 100;
	if (TitanAPI_GetSetting(client, "volume", volume))
	{
		g_Settings[client].volume = float(volume < 0 ? 0 : (volume > 100 ? 100 : volume)) / 100.0;
	}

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
	Cache_SlotString(client, "taunt", "function", g_sTaunt[client], EFFECT_FN_LEN);
	Cache_SlotString(client, "ubercharge", "function", g_sUbercharge[client], EFFECT_FN_LEN);
	Cache_SlotString(client, "deathcry", "function", g_sDeathCry[client], EFFECT_FN_LEN);
	Cache_SlotString(client, "trail", "function", g_sTrail[client], PLATFORM_MAX_PATH);

	// Dispenser theme function: "<sound>,<loop length in seconds>".
	char theme[EFFECT_FN_LEN];
	if (Cache_SlotString(client, "dispenser", "function", theme, sizeof(theme)))
	{
		char parts[2][EFFECT_FN_LEN];
		ExplodeString(theme, ",", parts, sizeof(parts), sizeof(parts[]));
		strcopy(g_sDispenserTheme[client], EFFECT_FN_LEN, parts[0]);
		g_fDispenserLength[client] = StringToFloat(parts[1]);
		Cache_SlotString(client, "dispenser", "name", g_sDispenserName[client], EFFECT_NAME_LEN);
		Cache_SlotString(client, "dispenser", "quality", g_sDispenserQuality[client], 32);
	}
}
