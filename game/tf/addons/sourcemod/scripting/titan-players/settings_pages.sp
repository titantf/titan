// titan-players: the first screen of !settings, the list of its pages (sections).
// A page itself is settings.sp.

/** First row of the page of the main list the player picked from (#1915). */
int g_iSettingsFirst[MAXPLAYERS + 1];

/** The list of pages. `!settings` comes here through settings_search.sp, once the saved settings are loaded. */
void Settings_ShowPages(int client)
{
	SettingsSearch_Clear(client);
	SettingsNew_Leave(client);
	Menu menu = new Menu(Menu_Settings, MENU_ACTIONS_DEFAULT | MenuAction_Cancel | MenuAction_DisplayItem);
	Titan_MenuTitle(menu, "Settings\n \n");
	char info[8], text[64];
	for (int page = 0; page < sizeof(g_TitanSettingSections); page++)
	{
		IntToString(page, info, sizeof(info));
		bool buy = Settings_IsPlusPage(page) && Settings_NeedsPlus(client);
		SettingsNew_Text(text, sizeof(text), buy ? "Get Titan+" : g_TitanSettingSections[page].title, SettingsNew_HasSection(client, page));
		menu.AddItem(info, text);
	}
	menu.AddItem("web", "All settings (website)");
	menu.AddItem("pages", "Website pages");
	menu.ExitBackButton = true;
	int first = Lists_First(g_iSettingsFirst[client], menu.ItemCount);
	if (menu.DisplayAt(client, first, MENU_TIME_FOREVER))
	{
		SettingsNew_Shown(client, SettingsView_Pages, first);
	}
}

void Settings_RedrawPages(int client, int first)
{
	g_iSettingsFirst[client] = first;
	Settings_ShowPages(client);
}

public int Menu_Settings(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[8];
			SettingsNew_Closed(client);
			menu.GetItem(item, info, sizeof(info));
			g_iSettingsFirst[client] = menu.Selection;
			if (StrEqual(info, "web"))
			{
				Motd_OpenSite(client, "/settings");
				Command_Settings(client, 0);
			}
			else if (StrEqual(info, "pages"))
			{
				Pages_ShowFrom(client, true);
			}
			else
			{
				Settings_ShowPage(client, StringToInt(info), 0);
			}
		}
		case MenuAction_Cancel:
		{
			SettingsNew_Closed(client);
			g_iSettingsFirst[client] = 0;
			if (item == MenuCancel_Exit)
			{
				Settings_Saved(client);
			}
			else if (item == MenuCancel_ExitBack)
			{
				Today_Show(client);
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
