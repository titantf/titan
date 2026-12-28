// titan-players: `!settings <text>` (#1915). The text is looked up in the names of
// the pages and of every setting the player has a row for: one hit opens its page
// at once, several are a list. Back from a page goes to that list, else to all pages.

/** Rows of the list that are no setting: a page, the website's settings, the website's pages. */
#define SETTINGS_FOUND_PAGE "page"
#define SETTINGS_FOUND_WEB "web"
#define SETTINGS_FOUND_PAGES "pages"

static char g_sSettingsTyped[MAXPLAYERS + 1][TITAN_SEARCH_LEN];
static int g_iSettingsFound[MAXPLAYERS + 1]; // first row of the page of the list

void SettingsSearch_Init()
{
	AddCommandListener(Listener_Settings, "sm_settings");
}

void SettingsSearch_Clear(int client)
{
	g_sSettingsTyped[client][0] = '\0';
	g_iSettingsFound[client] = 0;
}

void Settings_OnDisconnect(int client)
{
	SettingsSearch_Clear(client);
	SettingsNew_OnDisconnect(client);
	g_iSettingsFirst[client] = 0;
	g_bChanged[client] = false; // the next player in this slot changed nothing yet (#4457)
}

/** `!settings` is the list of pages; with a text it finds a page or a setting. */
public Action Command_Settings(int client, int args)
{
	if (Players_IsHuman(client))
	{
		char typed[TITAN_SEARCH_LEN];
		Lists_Typed(args, typed, sizeof(typed));
		SettingsSearch_Open(client, typed);
	}
	return Plugin_Handled;
}

/** Client Preferences has a sm_settings too (its cookie menu, also !cookies): a player gets this menu only. */
public Action Listener_Settings(int client, const char[] command, int args)
{
	if (!Players_IsHuman(client))
	{
		return Plugin_Continue;
	}
	Command_Settings(client, args);
	return Plugin_Stop;
}

/** `!hud` is the HUD page at once; with a text it finds a setting, like `!settings`. */
public Action Command_Hud(int client, int args)
{
	if (args > 0 || !Players_IsHuman(client))
	{
		return Command_Settings(client, args);
	}
	SettingsSearch_Open(client, "hud");
	return Plugin_Handled;
}

/**
 * Look `typed` up ("" is the list of pages). Waits for the saved settings: before
 * that every row would show its default as the player's choice.
 */
void SettingsSearch_Open(int client, const char[] typed)
{
	strcopy(g_sSettingsTyped[client], sizeof(g_sSettingsTyped[]), typed);
	SettingsNew_Ask(client);
	Titan_LoadingUntil(client, Players_SettingsReady, SettingsSearch_OpenLoaded, 0, "Loading your settings");
}

/** Nothing fits: that is said in chat, above the list of pages. */
static void SettingsSearch_OpenLoaded(int client, any data)
{
	char typed[TITAN_SEARCH_LEN];
	strcopy(typed, sizeof(typed), g_sSettingsTyped[client]); // SettingsSearch_Show forgets it
	g_iSettingsFound[client] = 0;
	if (typed[0] != '\0')
	{
		if (SettingsSearch_Show(client, true))
		{
			return;
		}
		Players_Reply(client, "No setting is called %s%s%s. Pick a page from the menu.", C_BLUE, typed, C_WHITE);
	}
	Settings_ShowPages(client);
}

/** Back from a page of settings: the hits it was picked from, else all pages. */
void SettingsSearch_Back(int client)
{
	if (g_sSettingsTyped[client][0] == '\0' || !SettingsSearch_Show(client, false))
	{
		Command_Settings(client, 0);
	}
}

/** Every page and setting this player can open: its name, its menu text and what picking it opens. */
static void SettingsSearch_Collect(int client, ArrayList names, ArrayList labels, ArrayList keys)
{
	char key[32];
	for (int page = 0; page < sizeof(g_TitanSettingSections); page++)
	{
		names.PushString(g_TitanSettingSections[page].title);
		labels.PushString(g_TitanSettingSections[page].title);
		Format(key, sizeof(key), "%s=%d", SETTINGS_FOUND_PAGE, page);
		keys.PushString(key);
	}
	for (int def = 0; def < sizeof(g_TitanSettings); def++)
	{
		if (Settings_IsRow(client, def))
		{
			names.PushString(g_TitanSettings[def].label);
			labels.PushString(g_TitanSettings[def].label);
			keys.PushString(g_TitanSettings[def].key);
		}
	}
	for (int i = 0; i < sizeof(g_sHideKeys); i++)
	{
		names.PushString(g_sHideLabels[i]);
		labels.PushString(g_sHideLabels[i]);
		keys.PushString(g_sHideKeys[i]);
	}
	names.PushString("Web");
	labels.PushString("All settings (website)");
	keys.PushString(SETTINGS_FOUND_WEB);
	names.PushString("Website pages");
	labels.PushString("Website pages");
	keys.PushString(SETTINGS_FOUND_PAGES);
}

/** A hit that is new: a setting, or a page with one. */
static bool SettingsSearch_IsNew(int client, const char[] key)
{
	if (strncmp(key, "page=", 5) == 0)
	{
		return SettingsNew_HasSection(client, StringToInt(key[5]));
	}
	int def = TitanSettings_Find(key);
	return def != -1 && SettingsNew_Has(client, def);
}

/** Show the hits of g_sSettingsTyped; `open`: the only one opens at once. False when there is no list to show. */
static bool SettingsSearch_Show(int client, bool open)
{
	SettingsNew_Leave(client);
	ArrayList names = new ArrayList(ByteCountToCells(64));
	ArrayList labels = new ArrayList(ByteCountToCells(64));
	ArrayList keys = new ArrayList(ByteCountToCells(32));
	ArrayList hits = new ArrayList();
	SettingsSearch_Collect(client, names, labels, keys);
	char only[32];
	int whole = SettingsSearch_Page(g_sSettingsTyped[client]);
	int found = 1;
	if (whole != -1)
	{
		Format(only, sizeof(only), "%s=%d", SETTINGS_FOUND_PAGE, whole);
	}
	else
	{
		found = Lists_Find(names, g_sSettingsTyped[client], hits);
		if (found == 1)
		{
			keys.GetString(hits.Get(0), only, sizeof(only));
		}
	}
	if (found > 1)
	{
		Menu menu = new Menu(Menu_SettingsFound, MENU_ACTIONS_DEFAULT | MenuAction_Cancel | MenuAction_DisplayItem);
		char title[TITAN_MENU_WIDTH * 4 + 4], label[64], row[64], key[32];
		Lists_Row(title, sizeof(title), "Settings -> ", g_sSettingsTyped[client], "");
		Titan_MenuTitle(menu, "%s", title);
		for (int i = 0; i < found; i++)
		{
			labels.GetString(hits.Get(i), label, sizeof(label));
			keys.GetString(hits.Get(i), key, sizeof(key));
			SettingsNew_Text(row, sizeof(row), label, SettingsSearch_IsNew(client, key));
			menu.AddItem(key, row);
		}
		menu.ExitBackButton = true;
		int first = Lists_First(g_iSettingsFound[client], menu.ItemCount);
		if (menu.DisplayAt(client, first, MENU_TIME_FOREVER))
		{
			SettingsNew_Shown(client, SettingsView_Found, first);
		}
	}
	delete names;
	delete labels;
	delete keys;
	delete hits;
	if (found > 1)
	{
		return true;
	}
	SettingsSearch_Clear(client);
	if (!open || found == 0)
	{
		return false;
	}
	SettingsSearch_Pick(client, only);
	return true;
}

void SettingsSearch_Redraw(int client, int first)
{
	g_iSettingsFound[client] = first;
	SettingsSearch_Show(client, false);
}

/** The page with exactly this name ("hud"), or -1: it opens at once, whatever settings also fit. */
static int SettingsSearch_Page(const char[] typed)
{
	for (int page = 0; page < sizeof(g_TitanSettingSections); page++)
	{
		if (StrEqual(typed, g_TitanSettingSections[page].title, false) || StrEqual(typed, g_TitanSettingSections[page].id, false))
		{
			return page;
		}
	}
	return -1;
}

/** Open a page, or the page a setting is on at that setting. */
static void SettingsSearch_Pick(int client, const char[] key)
{
	if (strncmp(key, "page=", 5) == 0)
	{
		Settings_ShowPage(client, StringToInt(key[5]), 0);
		return;
	}
	if (StrEqual(key, SETTINGS_FOUND_WEB))
	{
		Motd_OpenSite(client, "/settings");
		SettingsSearch_Back(client);
		return;
	}
	if (StrEqual(key, SETTINGS_FOUND_PAGES))
	{
		Pages_ShowFrom(client, true);
		return;
	}
	int page = SettingsSearch_Page("hud"); // the Hide rows
	int row = 0;
	int target = TitanSettings_Find(key);
	if (target != -1)
	{
		page = g_TitanSettings[target].section;
	}
	if (Settings_IsPlusPage(page) && !g_Player[client].plus)
	{
		Settings_ShowPage(client, page, 0); // the !plus menu, or the website for staff
		return;
	}
	for (int def = 0; def < sizeof(g_TitanSettings) && def != target; def++)
	{
		if (g_TitanSettings[def].section == page && Settings_IsRow(client, def))
		{
			row++;
		}
	}
	for (int i = 0; i < sizeof(g_sHideKeys); i++)
	{
		if (StrEqual(g_sHideKeys[i], key))
		{
			row += i;
		}
	}
	Settings_ShowPage(client, page, row / LISTS_MENU_ROWS * LISTS_MENU_ROWS);
}

public int Menu_SettingsFound(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char key[32];
			SettingsNew_Closed(client);
			menu.GetItem(item, key, sizeof(key));
			g_iSettingsFound[client] = menu.Selection;
			SettingsSearch_Pick(client, key);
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
				Command_Settings(client, 0);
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
