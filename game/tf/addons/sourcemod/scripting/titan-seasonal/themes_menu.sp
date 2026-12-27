// titan-seasonal: the menu of the themes (titantf/titan#330): !themes, and "Map
// themes" under Server Commands in the admin menu (testmenu.sp of titan-admin).
// First the theme, then for how long: this map now, this map always, every map of
// this server until it is turned off, or every server (titantf/titan#1857). Its first
// line, "Customize", mixes a look of one's own (themes_custom.sp); the saved ones come
// next, then ours.
//
// One admin at a time can also look at a theme alone for a while: its sky, its colours,
// its fog and what falls. Its light is not in there, the game has one light for everyone.
//
// The info of an item is the name of the theme, not its number: a preset that is removed
// while the menu is open is then missed, not mistaken for another one.

#define THEME_PREVIEW_TIME  20.0
#define THEME_PREVIEW_LONG  60.0    // while they make a mix
#define THEME_MENU_CUSTOM   "+"     // the item "Customize"

// What themes_presets.sp asks the website to do.
enum ThemePost
{
	ThemePost_New = 0,  // save their mix under a new name
	ThemePost_Change,   // ... in the place of a preset
	ThemePost_Rename,
	ThemePost_Copy,
	ThemePost_Delete,
	ThemePost_Every     // a theme for every server
}

static Handle s_hPreview;
static int s_iThemeFirst[MAXPLAYERS + 1]; // first row of the page of the list they picked from

void ThemeMenu_Init()
{
	RegAdminCmd("sm_themes", Command_Themes, ADMFLAG_CONFIG, "Menu to choose or make the sky, light, fog and weather of this map, of every map or of every server");
}

void ThemeMenu_OnMapStart()
{
	s_hPreview = null; // the map change stopped it
}

public Action Command_Themes(int client, int args)
{
	if (client == 0)
	{
		Seasonal_Reply(client, "The menu is for players. Here: %s", THEME_USAGE);
		return Plugin_Handled;
	}
	s_iThemeFirst[client] = 0;
	ThemeMenu_Show(client);
	return Plugin_Handled;
}

void ThemeMenu_Show(int client)
{
	char why[32], here[32], dates[160];
	ThemeChoose_Why(why, sizeof(why));
	ThemeDate date = ThemeDate_Text(dates, sizeof(dates), "\n");
	Theme_CurrentTitle(here, sizeof(here));
	Menu menu = new Menu(Menu_OnTheme);
	if (date != ThemeDate_None)
	{
		StrCat(dates, sizeof(dates), date == ThemeDate_NewYear ? ".\nYour choice shows after it."
			: ".\nA choice for this map shows now,\nthe others after the holidays.");
	}
	Titan_MenuTitle(menu, "Map themes\nOn now: %s\n(%s)%s", here, why, dates);
	menu.AddItem(THEME_MENU_CUSTOM, "Customize: make your own");
	for (int i = THEME_PRESET; i < THEME_PRESET + THEME_PRESETS; i++)
	{
		ThemeMenu_AddTheme(menu, i);
	}
	for (int i = 1; i <= THEME_CHOICES; i++)
	{
		ThemeMenu_AddTheme(menu, i % THEME_CHOICES); // the map's own look last
	}
	menu.DisplayAt(client, s_iThemeFirst[client] < menu.ItemCount ? s_iThemeFirst[client] : 0, MENU_TIME_FOREVER);
}

/** One line of the menu; none for an empty place of a preset. */
static void ThemeMenu_AddTheme(Menu menu, int choice)
{
	char name[16], title[32];
	Theme_ChoiceName(choice, name, sizeof(name));
	Theme_ChoiceTitle(choice, title, sizeof(title));
	if (name[0] != '\0')
	{
		menu.AddItem(name, title);
	}
}

public int Menu_OnTheme(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char name[16];
		menu.GetItem(item, name, sizeof(name));
		s_iThemeFirst[client] = menu.Selection;
		if (StrEqual(name, THEME_MENU_CUSTOM))
		{
			ThemeCustom_Show(client);
			return 0;
		}
		ThemeMenu_ShowWhere(client, name);
	}
	return 0;
}

/** The theme of that name is still there; else says so and goes back to the list. */
static bool ThemeMenu_Known(int client, const char[] name, int &choice)
{
	choice = Theme_ChoiceByName(name);
	if (choice != THEME_UNSET)
	{
		return true;
	}
	Seasonal_Reply(client, "That preset is not there any more.");
	ThemeMenu_Show(client);
	return false;
}

/** For how long, and what else can be done with it. The info of each item is a letter or the number of a ThemeWhere, then the name. */
void ThemeMenu_ShowWhere(int client, const char[] name)
{
	int choice;
	if (!ThemeMenu_Known(client, name, choice))
	{
		return;
	}
	char title[32];
	Theme_ChoiceTitle(choice, title, sizeof(title));
	bool own = choice == view_as<int>(Theme_None);
	Menu menu = new Menu(Menu_OnThemeWhere);
	Titan_MenuTitle(menu, "Map themes -> %s", title);
	ThemeMenu_AddWhere(menu, name, "0", "This map now");
	ThemeMenu_AddWhere(menu, name, "2", "This map always");
	ThemeMenu_AddWhere(menu, name, "3", own ? "Every map: forget all saved" : "Every map until I turn it off");
	ThemeMenu_AddWhere(menu, name, "a", own ? "Every server: forget all saved" : "Every server, every map");
	if (!own && choice != THEME_RANDOM)
	{
		ThemeMenu_AddWhere(menu, name, "p", "Show it only to me (20 s)");
	}
	if (choice != THEME_RANDOM)
	{
		ThemeMenu_AddWhere(menu, name, "c", "Customize from this");
	}
	if (choice >= THEME_PRESET)
	{
		ThemeMenu_AddWhere(menu, name, "n", "Rename");
		ThemeMenu_AddWhere(menu, name, "y", "Copy");
		ThemeMenu_AddWhere(menu, name, "d", "Delete");
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

static void ThemeMenu_AddWhere(Menu menu, const char[] name, const char[] what, const char[] text)
{
	char info[24];
	Format(info, sizeof(info), "%s%s", what, name);
	menu.AddItem(info, text);
}

public int Menu_OnThemeWhere(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		ThemeMenu_Show(client);
	}
	else if (action == MenuAction_Select)
	{
		char info[24];
		int choice;
		menu.GetItem(item, info, sizeof(info));
		if (!ThemeMenu_Known(client, info[1], choice))
		{
			return 0;
		}
		switch (info[0])
		{
			case 'p':
			{
				ThemeMenu_Preview(client, view_as<ThemeId>(choice), THEME_PREVIEW_TIME, true);
				ThemeMenu_ShowWhere(client, info[1]);
			}
			case 'c':
			{
				ThemeCustom_From(client, view_as<ThemeId>(choice));
			}
			case 'n':
			{
				ThemePresets_AskName(client, ThemePost_Rename, info[1]);
			}
			case 'y':
			{
				ThemePresets_AskName(client, ThemePost_Copy, info[1]);
			}
			case 'a', 'd':
			{
				ThemeMenu_ShowSure(client, info[1], info[0] == 'd');
			}
			default:
			{
				ThemeMenu_PreviewEnd();
				ThemeChoose_Pick(client, choice, view_as<ThemeWhere>(info[0] - '0'));
				ThemeMenu_Show(client);
			}
		}
	}
	return 0;
}

/** Asks once more before every server changes, or a preset goes for all of them. */
static void ThemeMenu_ShowSure(int client, const char[] name, bool remove)
{
	char title[32], info[24];
	Theme_ChoiceTitle(Theme_ChoiceByName(name), title, sizeof(title));
	Menu menu = new Menu(Menu_OnThemeSure);
	if (remove)
	{
		Titan_MenuTitle(menu, "Delete %s?\nIt goes from every server.", title);
	}
	else
	{
		Titan_MenuTitle(menu, "%s on every server?\nIt comes on all maps that\nhave no theme of their own.", title);
	}
	Format(info, sizeof(info), "%s%s", remove ? "d" : "a", name);
	menu.AddItem(info, remove ? "Yes, delete it" : "Yes, on every server");
	Format(info, sizeof(info), "b%s", name);
	menu.AddItem(info, "No, go back");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_OnThemeSure(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[24];
		menu.GetItem(item, info, sizeof(info));
		if (info[0] == 'b')
		{
			ThemeMenu_ShowWhere(client, info[1]);
			return 0;
		}
		ThemeMenu_PreviewEnd();
		ThemePresets_Send(client, info[0] == 'd' ? ThemePost_Delete : ThemePost_Every, info[1], "");
	}
	return 0;
}

/** Shows one admin a theme for so many seconds; `tell` says what they see. False when another admin is looking at one. */
bool ThemeMenu_Preview(int client, ThemeId theme, float time, bool tell)
{
	int other = Fog_PreviewClient();
	if (other != 0 && other != client)
	{
		if (tell)
		{
			Seasonal_Reply(client, "Another admin is looking at a theme. Try again in a minute.");
		}
		return false;
	}
	ThemeMenu_PreviewStop(false);
	Fog_Preview(client, theme);
	Theme_SkyTo(client, theme);
	ThemeColor_Preview(client, theme);
	Weather_Preview(client, theme);
	s_hPreview = CreateTimer(time, Timer_ThemePreview, _, TIMER_FLAG_NO_MAPCHANGE);
	if (tell)
	{
		char title[32];
		Theme_ChoiceTitle(view_as<int>(theme), title, sizeof(title));
		bool off = !g_bSnowSetting[client] || g_bLowPerformance[client];
		Seasonal_Reply(client, "Only you see %s for %d seconds: its sky, its colours%s. Its light comes when you choose it.", title,
			RoundToCeil(time), off ? " (you have snow and fog off, see !snow)" : Fog_MapKeeps() ? " and its weather (a Slender map keeps its own fog)" : ", its fog and its weather");
	}
	return true;
}

public Action Timer_ThemePreview(Handle timer)
{
	s_hPreview = null;
	ThemeMenu_PreviewEnd();
	return Plugin_Stop;
}

/** The admin who looks at a theme alone sees what everyone sees again. */
void ThemeMenu_PreviewEnd()
{
	ThemeMenu_PreviewStop(true);
}

/** `back`: with the sky of the map; without it another preview comes at once. */
static void ThemeMenu_PreviewStop(bool back)
{
	delete s_hPreview;
	ThemeColor_PreviewEnd();
	int client = Fog_PreviewClient();
	if (client == 0)
	{
		return;
	}
	Fog_PreviewEnd();
	if (back)
	{
		Fall_PreviewEnd();
	}
	if (back && Seasonal_IsHuman(client))
	{
		Theme_SkyTo(client, Theme_Current());
	}
}
