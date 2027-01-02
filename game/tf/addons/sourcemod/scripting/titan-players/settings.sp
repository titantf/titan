// titan-players: one page of the !settings menu (legacy titan/settings/*). The
// list of pages is settings_pages.sp. The pages and their rows are
// titan/settings.inc, generated from the list the website and the launcher use too (packages/contracts/src/player-settings.ts). A choice is
// written with TitanAPI_SetSetting (coalesced into `player.settings.set`,
// last-write-wins per key against website edits), so leaving the menu after a
// change only prints that it is saved. Four rows run the command that owns
// them: third person (titan-cosmetics), the chat prefix (titan-chat), the
// radio volume (titan-cosmetics) and the MvM upgrade order (titan-mvm).
// Footprints, killstreak sheen, killstreaker and the sizes have many
// options: their row opens the menu of titan-cosmetics, which leads back here. The level HUD position has
// a menu in settings_place.sp (#120). Titan+ choices are no game settings: the
// title and the trail change through titan-plus, the colours on the website.
// The word "New" at what came lately is settings_new.sp (#3001).
// HUD hiding (m_iHideHUD) is per-life and local, as before.

#define HIDEHUD_FLAG_ALL (1 << 2)
#define HIDEHUD_FLAG_HEALTH (1 << 3)
#define HIDEHUD_FLAG_CHAT (1 << 7)
#define HIDEHUD_FLAG_CROSSHAIR (1 << 8)

// Rows of this server only, under the Hud page: not stored on the account.
stock const char g_sHideKeys[][] = { "#hud", "#health", "#chat", "#crosshair" };
stock const char g_sHideLabels[][] = { "Hide Hud", "Hide Health", "Hide Chat", "Hide Crosshair" };
static const int g_iHideFlags[] = { HIDEHUD_FLAG_ALL, HIDEHUD_FLAG_HEALTH, HIDEHUD_FLAG_CHAT, HIDEHUD_FLAG_CROSSHAIR };

bool g_bChanged[MAXPLAYERS + 1];

void Settings_Init()
{
	RegConsoleCmd("sm_hud", Command_Hud, "Open the HUD settings, or find a setting: sm_hud [name]");
	RegConsoleCmd("sm_set", Command_Settings, "Open the settings menu, or find a setting: sm_settings [name]");
	RegConsoleCmd("sm_setting", Command_Settings, "Open the settings menu, or find a setting: sm_settings [name]");
	RegConsoleCmd("sm_settings", Command_Settings, "Open the settings menu, or find a setting: sm_settings [name]");
	RegConsoleCmd("sm_titan", Command_Settings, "Open the settings menu, or find a setting: sm_settings [name]");
}

void Settings_Saved(int client)
{
	if (g_bChanged[client])
	{
		g_bChanged[client] = false;
		Players_Reply(client, "Your settings have been saved.");
	}
}

/* ---------------------------------- rows ----------------------------------- */

bool Settings_IsPlusPage(int page)
{
	return StrEqual(g_TitanSettingSections[page].id, "plus");
}

/** A Titan+ choice as the `plus` section has it, "" when never chosen. */
static void Settings_PlusValue(int client, int def, char[] out, int maxlen)
{
	out[0] = '\0';
	if (g_bApi)
	{
		char path[48];
		Format(path, sizeof(path), "plus.%s", g_TitanSettings[def].key);
		TitanAPI_GetString(client, path, out, maxlen);
	}
}

int Settings_Value(int client, int def)
{
	char text[16];
	int fallback = g_TitanSettings[def].fallback;
	if (Settings_IsPlusPage(g_TitanSettings[def].section))
	{
		Settings_PlusValue(client, def, text, sizeof(text));
		return text[0] != '\0' ? StringToInt(text) : fallback;
	}
	if (StrEqual(g_TitanSettings[def].key, "chatPrefix"))
	{
		// Written as text; `levelTiers` is the number the old website saved.
		if (g_bApi && TitanAPI_GetSettingString(client, "chatPrefix", text, sizeof(text)) && text[0] != '\0')
		{
			return StringToInt(text);
		}
		return Setting_Get(client, "levelTiers", fallback);
	}
	return Setting_Get(client, g_TitanSettings[def].key, fallback);
}

/** Empty is Titan's order. False while titan-api's settings lack the key. */
static bool Settings_UpgradeOrder(int client, bool &own)
{
	char text[8];
	bool served = g_bApi && TitanAPI_GetSettingString(client, "mvmUpgradeOrder", text, sizeof(text));
	own = served && text[0] != '\0';
	return served;
}

/**
 * No row for a setting the API does not send: this list is newer than the website then, and
 * the choice would be lost. Only for settings the API always sends once it knows them.
 */
static bool Settings_IsServed(int client, int def)
{
	if (StrEqual(g_TitanSettings[def].key, "mvmUpgradeOrder"))
	{
		bool own;
		return Settings_UpgradeOrder(client, own);
	}
	char path[48], text[16];
	Format(path, sizeof(path), "|%s|", g_TitanSettings[def].key);
	if (StrContains("|chatPrefixColor|customTitleRed|customTitleRedColor|customTitleBlu|customTitleBluColor|joinMessage|chatRainbowTag|chatRainbowName|chatRainbowMessage|targetHudStatus|", path) != -1)
	{
		Format(path, sizeof(path), "plus.%s", g_TitanSettings[def].key);
		return g_bApi && TitanAPI_GetString(client, path, text, sizeof(text));
	}
	static const char keys[][] = {
		"sidePanel", "buildingHats", "footprints", "killstreakAmount", "killstreakSheen", "killstreakEffect", "saySounds", "saySoundsChat",
		"skinWeapons", "glow", "bodySize", "headSize", "torsoSize", "handSize", "tradeAds", "seasonalMusic", "entranceThemes", "roundStartMusic", "roundEndMusic", "music", "tradeChat", "zombieSkin", "voicePitch",
		"afkAutoplay", "afkServerOffer", "autoSeed", "lowPerformance", "strangeHud", "contractSummary", "campaignNotifications", "levelHudX", "levelHudY", "logo", "mentionSounds", "mentionSoundVolume", "mentionSound", "merchantVoices",
		"mvmTimer", "mvmTimerClock", "mvmTimes", "mvmTimesPr", "mvmTimesWr", "mvmTimesStars", "maHints", "engineerPads", "amplifier", "trailGun", "autoOpenChests", "autoHatchEggs", "petMessages"
	};
	for (int i = 0; i < sizeof(keys); i++)
	{
		if (StrEqual(g_TitanSettings[def].key, keys[i]))
		{
			int value;
			return g_bApi && TitanAPI_GetSetting(client, keys[i], value);
		}
	}
	return true;
}

static void Settings_ItemText(int client, int def, char[] out, int maxlen)
{
	char shown[TITAN_PRESET_NAME_LEN], mark[8];
	strcopy(mark, sizeof(mark), SettingsNew_Has(client, def) ? SETTINGS_NEW_MARK : "");
	if (StrEqual(g_TitanSettings[def].key, "loadoutPreset") && g_bApi)
	{
		TitanPreset_Name(client, Settings_Value(client, def), shown, sizeof(shown));
		Format(out, maxlen, "[%s] %s%s", shown, g_TitanSettings[def].label, mark);
		return;
	}
	switch (g_TitanSettings[def].type)
	{
		case TitanSetting_Boolean:
		{
			bool on = (Settings_Value(client, def) != 0) != g_TitanSettings[def].inverted;
			strcopy(shown, sizeof(shown), on ? "ON" : "OFF");
		}
		case TitanSetting_Integer:
		{
			Format(shown, sizeof(shown), "%d%s", Settings_Value(client, def), g_TitanSettings[def].unit);
		}
		case TitanSetting_Choice:
		{
			int row = TitanSettings_OptionRow(def, Settings_Value(client, def));
			if (row == -1)
			{
				row = TitanSettings_OptionRow(def, g_TitanSettings[def].fallback);
			}
			strcopy(shown, sizeof(shown), g_TitanSettingOptions[row].label);
		}
		default:
		{
			bool own;
			Settings_PlusValue(client, def, shown, sizeof(shown));
			if (StrEqual(g_TitanSettings[def].key, "mvmUpgradeOrder"))
			{
				Settings_UpgradeOrder(client, own);
				strcopy(shown, sizeof(shown), own ? "Yours" : "Titan's");
			}
			else if (shown[0] == '\0')
			{
				strcopy(shown, sizeof(shown), g_TitanSettings[def].type == TitanSetting_Colour ? "Default" : "None");
			}
		}
	}
	char after[96];
	Format(after, sizeof(after), "] %s%s%s", g_TitanSettings[def].label, Settings_OpensSite(def) ? " (website)" : "", mark);
	if (g_TitanSettings[def].type == TitanSetting_Colour)
	{
		Format(out, maxlen, "[%s%s", shown, after); // half a colour code says nothing
		return;
	}
	Lists_Row(out, maxlen, "[", shown, after);
}

/** A setting of another one's choice is left out while it does nothing, as on the website. */
static bool Settings_IsOffered(int client, int def)
{
	if (g_TitanSettings[def].shownKey[0] == '\0')
	{
		return true;
	}
	int other = TitanSettings_Find(g_TitanSettings[def].shownKey);
	// That one may hang on a third: the seconds per page on Rotate, Rotate on Manual (#6868).
	return other == -1 || Settings_Value(client, other) == g_TitanSettings[def].shownValue && Settings_IsOffered(client, other);
}

/** The setting has a row on its page for this player. */
bool Settings_IsRow(int client, int def)
{
	return TitanSettings_MayUse(client, g_TitanSettings[def].access) && Settings_IsOffered(client, def)
		&& Settings_IsServed(client, def);
}

void Settings_ShowPage(int client, int page, int firstItem)
{
	if (Settings_IsPlusPage(page) && Settings_NeedsPlus(client))
	{
		Settings_BuyPlus(client);
		return;
	}
	Menu menu = new Menu(Menu_SettingsPage, MENU_ACTIONS_DEFAULT | MenuAction_Cancel | MenuAction_DisplayItem);
	Titan_MenuTitle(menu, "Settings -> %s\n \n", g_TitanSettingSections[page].title);
	char text[112];
	if (Settings_IsPlusPage(page) && !g_Player[client].plus)
	{
		// titan-plus only serves subscribers; the website lets staff in too.
		menu.AddItem("@/plus/perks", "Titan+ settings (website)");
	}
	else
	{
		for (int def = 0; def < sizeof(g_TitanSettings); def++)
		{
			if (g_TitanSettings[def].section == page && Settings_IsRow(client, def))
			{
				Settings_ItemText(client, def, text, sizeof(text));
				if (SettingsNew_Has(client, def))
				{
					SettingsNew_Keep(text, sizeof(text));
				}
				menu.AddItem(g_TitanSettings[def].key, text);
			}
		}
		SettingsNew_Open(client, page);
	}
	if (StrEqual(g_TitanSettingSections[page].id, "hud"))
	{
		int hide = GetEntProp(client, Prop_Send, "m_iHideHUD");
		for (int i = 0; i < sizeof(g_sHideKeys); i++)
		{
			Format(text, sizeof(text), "[%s] %s", (hide & g_iHideFlags[i]) ? "ON" : "OFF", g_sHideLabels[i]);
			menu.AddItem(g_sHideKeys[i], text);
		}
	}
	menu.ExitBackButton = true;
	// Remember the page in a hidden item of the menu.
	PushMenuCell(menu, "page", page);
	if (menu.DisplayAt(client, firstItem, MENU_TIME_FOREVER))
	{
		SettingsNew_Shown(client, SettingsView_Page, firstItem, page);
	}
}

/* --------------------------------- changes --------------------------------- */

/** A row with a menu of its own in titan-cosmetics or titan-items. True when that menu is open now. */
static bool Settings_OpenChoice(int client, const char[] key)
{
	char command[16], list[8];
	if (StrEqual(key, "footprints"))
	{
		strcopy(command, sizeof(command), "sm_footprints");
	}
	else if (StrEqual(key, "killstreakSheen") || StrEqual(key, "killstreakEffect"))
	{
		strcopy(command, sizeof(command), "sm_sheen");
		strcopy(list, sizeof(list), StrEqual(key, "killstreakSheen") ? "sheen" : "effect");
	}
	else if (StrEqual(key, "loadoutPreset"))
	{
		strcopy(command, sizeof(command), "sm_preset"); // titan-items: any number of presets, by name (#2024)
	}
	else if (StrEqual(key, "bodySize"))
	{
		strcopy(command, sizeof(command), "sm_resizeme");
	}
	else if (StrEqual(key, "headSize"))
	{
		strcopy(command, sizeof(command), "sm_head");
	}
	else if (StrEqual(key, "torsoSize"))
	{
		strcopy(command, sizeof(command), "sm_torso");
	}
	else if (StrEqual(key, "handSize") || StrEqual(key, "voicePitch"))
	{
		strcopy(command, sizeof(command), StrEqual(key, "handSize") ? "sm_hands" : "sm_pitch");
	}
	if (command[0] == '\0' || !CommandExists(command))
	{
		return false;
	}
	FakeClientCommand(client, "%s %s", command, list);
	return true;
}

static void Settings_Select(int client, const char[] key)
{
	for (int i = 0; i < sizeof(g_sHideKeys); i++)
	{
		if (StrEqual(g_sHideKeys[i], key))
		{
			SetEntProp(client, Prop_Send, "m_iHideHUD", GetEntProp(client, Prop_Send, "m_iHideHUD") ^ g_iHideFlags[i]);
			return;
		}
	}
	if (key[0] == '@')
	{
		Motd_OpenSite(client, key[1]);
		return;
	}
	int def = TitanSettings_Find(key);
	if (def == -1)
	{
		return;
	}
	if (Settings_IsPlusPage(g_TitanSettings[def].section))
	{
		Settings_SelectPlus(client, def);
		return;
	}
	if (g_TitanSettings[def].type == TitanSetting_Colour || g_TitanSettings[def].type == TitanSetting_Text)
	{
		Motd_OpenSite(client, "/settings/game");
		return;
	}
	if ((StrEqual(key, "hideEffects") || StrEqual(key, "snow")) && g_bApi && Titan_IsLowPerformance(client))
	{
		Players_Reply(client, Titan_IsContentOff(client) ? TITAN_CONTENTOFF_TEXT : TITAN_LOWPERF_TEXT);
		return;
	}
	if (StrEqual(key, "chatPrefix"))
	{
		FakeClientCommand(client, "sm_chatprefix"); // only opens its menu, which says itself what changed
		return;
	}
	g_bChanged[client] = true;
	if (StrEqual(key, "shortChatPrefix"))
	{
		FakeClientCommand(client, "sm_chatprefix short");
		return;
	}
	int value = TitanSettings_Next(client, def, Settings_Value(client, def));
	if (StrEqual(key, "fov") && value > 0 && value < 20)
	{
		value = 20; // FOV_MIN of fov.sp: less than that is the game's own view, like 0
	}
	if (StrEqual(key, "radioVolume") || StrEqual(key, "music"))
	{
		// The plugin that plays it stores the value and changes what is playing at once.
		FakeClientCommand(client, "%s %d", StrEqual(key, "music") ? "sm_music" : "sm_radiovolume", value);
		return;
	}
	if (StrEqual(key, "thirdPerson"))
	{
		// The third-person command of the server owns the camera; we keep the preference.
		FakeClientCommand(client, value != 0 ? "sm_thirdperson" : "sm_firstperson");
	}
	else if (StrEqual(key, "mute"))
	{
		// Like the website: custom item sounds on means the content pack is there.
		Setting_Set(client, "installed", value != 0 ? 0 : 1);
	}
	Setting_Set(client, key, value);
	if (StrEqual(key, "bunnyHop"))
	{
		Bhop_Set(client, value != 0);
	}
	else if (StrEqual(key, "fov"))
	{
		Fov_Load(client);
	}
}

public int Menu_SettingsPage(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char key[32];
			SettingsNew_Closed(client);
			menu.GetItem(item, key, sizeof(key));
			if (StrEqual(key, "mvmUpgradeOrder") && CommandExists("sm_upgradeorder"))
			{
				// The menu of titan-mvm takes the place of this one.
				Settings_Saved(client);
				FakeClientCommand(client, "sm_upgradeorder");
				return 0;
			}
			if (Settings_IsPlace(key))
			{
				Settings_ShowPlace(client, MenuCell(menu, "page"), menu.Selection, 0);
				return 0;
			}
			if (Settings_OpenChoice(client, key))
			{
				return 0;
			}
			Settings_Select(client, key);
			// The chat prefix command updates the setting on the next frame.
			DataPack pack = new DataPack();
			pack.WriteCell(GetClientUserId(client));
			pack.WriteCell(MenuCell(menu, "page"));
			pack.WriteCell(menu.Selection);
			RequestFrame(Frame_ShowSettingsPage, pack);
		}
		case MenuAction_Cancel:
		{
			SettingsNew_Closed(client);
			if (item == MenuCancel_Exit)
			{
				Settings_Saved(client);
			}
			else if (item == MenuCancel_ExitBack)
			{
				SettingsSearch_Back(client);
			}
		}
		case MenuAction_DisplayItem:
		{
			SettingsNew_Drawn(client, item);
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}
