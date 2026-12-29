// titan-api: player settings. Each change is visible at once in the flat
// snapshot (`settings.<key>`) and coalesced into one player.settings.set per
// counter flush (or at disconnect). The other plugins hear about a change on the
// next frame, as TitanAPI_OnPlayerSectionUpdated "settings": many keep a copy.

/** The userid of a player whose changed settings the other plugins hear about on the next frame, 0 for none. */
static int s_iSettingsToTell[MAXPLAYERS + 1];

/** The flat `settings.<key>` value for reads, and a flush scheduled for the patch. */
static void Players_SetFlatSetting(int client, const char[] key, const char[] value)
{
	char path[PATH_LEN];
	Format(path, sizeof(path), "settings.%s", key);
	char old[VALUE_LEN];
	if (!g_Flat[client].GetString(path, old, sizeof(old)) || !StrEqual(old, value))
	{
		Players_TellSettings(client);
	}
	Players_SetOnlyHere(client, path, value);
	if (g_iNextCounterFlush[client] == 0)
	{
		g_iNextCounterFlush[client] = TitanAPI_NowInternal() + g_iCounterFlushSec;
	}
}

/**
 * The backend tells us about our own change too, but only after the flush and its answer: `!effects` took that
 * long to reach the lost trails (#4499). Not at once: the plugin that sets it still has its own work to do.
 */
static void Players_TellSettings(int client)
{
	int userid = GetClientUserId(client);
	if (s_iSettingsToTell[client] != userid)
	{
		s_iSettingsToTell[client] = userid;
		RequestFrame(Frame_TellSettings, userid);
	}
}

public void Frame_TellSettings(int userid)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_iSettingsToTell[client] != userid)
		{
			continue;
		}
		s_iSettingsToTell[client] = 0;
		// Not loaded yet: TitanAPI_OnPlayerLoaded still comes, and every plugin reads its settings then.
		if (GetClientOfUserId(userid) == client && IsClientInGame(client) && g_bLoaded[client])
		{
			ArrayList sections = new ArrayList(ByteCountToCells(64));
			sections.PushString("settings");
			Players_FireSectionsUpdated(client, sections);
			delete sections;
		}
	}
}

void Players_SetSettingInt(int client, const char[] key, int value)
{
	if (g_SettingsPatch[client] == null)
	{
		return;
	}
	char str[16];
	IntToString(value, str, sizeof(str));
	g_SettingsPatch[client].SetInt(key, value);
	Players_SetFlatSetting(client, key, str);
}

void Players_SetSettingString(int client, const char[] key, const char[] value)
{
	if (g_SettingsPatch[client] == null)
	{
		return;
	}
	g_SettingsPatch[client].SetString(key, value);
	Players_SetFlatSetting(client, key, value);
}

/**
 * A snapshot brought the `settings` section: keep the changes that were not
 * sent yet, or a website edit of one setting would undo them until the flush.
 */
void Players_KeepUnsentSettings(int client)
{
	if (g_SettingsPatch[client] == null)
	{
		return;
	}
	char key[PATH_LEN], path[PATH_LEN], value[VALUE_LEN];
	JSONObjectKeys keys = g_SettingsPatch[client].Keys();
	while (keys.ReadKey(key, sizeof(key)))
	{
		if (!g_SettingsPatch[client].GetString(key, value, sizeof(value)))
		{
			IntToString(g_SettingsPatch[client].GetInt(key), value, sizeof(value));
		}
		Format(path, sizeof(path), "settings.%s", key);
		Players_SetOnlyHere(client, path, value);
	}
	delete keys;
}

/** Coalesced player.settings.set with every key changed since the last flush. */
void Players_FlushSettings(int client)
{
	if (g_SettingsPatch[client] == null || g_SettingsPatch[client].Size == 0 || !Players_HasSession(client))
	{
		return;
	}
	JSONObject payload = new JSONObject();
	payload.Set("patch", g_SettingsPatch[client]);
	char unused[4];
	Outbox_Emit(client, "player.settings.set", payload, TitanEmit_Default, unused, 0);
	delete payload;
	delete g_SettingsPatch[client];
	g_SettingsPatch[client] = new JSONObject();
}
