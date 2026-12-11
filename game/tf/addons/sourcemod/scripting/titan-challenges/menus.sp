// titan-challenges: commands and menus (legacy titan/challenge/command.sp,
// menu.sp, local.sp, pin.sp, action.sp). Categories and sets are named from
// GET /challenges/catalog (cached by titan-api); the lists come from the
// player's snapshot objectives, so menus open instantly.

void Menus_Init()
{
	RegConsoleCmd("sm_cha", Command_Challenges, "Open the challenges menu.");
	RegConsoleCmd("sm_challenge", Command_Challenges, "Open the challenges menu.");
	RegConsoleCmd("sm_challenges", Command_Challenges, "Open the challenges menu.");
}

public Action Command_Challenges(int client, int args)
{
	if (!Challenges_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (!g_bApi)
	{
		Titan_PrintToChat(client, "Challenges are temporarily unavailable.");
		return Plugin_Handled;
	}
	Menus_Main(client);
	return Plugin_Handled;
}

void Menus_Main(int client)
{
	Menu menu = new Menu(Menus_MainHandler);
	menu.SetTitle("Challenges\n \n");
	menu.AddItem("Web", "[Web UI: Challenges]");
	menu.AddItem("Sync", "Force Sync");

	char line[256];
	Community_FormatLine(client, line, sizeof(line));
	menu.AddItem("Community", line);

	int pinned = 0, local = 0, total = Cache_Count(client);
	for (int i = 0; i < total; i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		pinned += slot.pinned ? 1 : 0;
		local += slot.local ? 1 : 0;
	}
	Format(line, sizeof(line), "Pinned (★%d)", pinned);
	menu.AddItem("Pinned", line);
	Format(line, sizeof(line), "Local (%d/%d)", local, total);
	menu.AddItem("Local", line);
	Format(line, sizeof(line), "Active (%d/%d)", total, CHALLENGES_MAX);
	menu.AddItem("Active", line);
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menus_MainHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char item[32];
		menu.GetItem(param, item, sizeof(item));
		if (StrEqual(item, "Web"))
		{
			char url[256];
			g_cvWebUrl.GetString(url, sizeof(url));
			Titan_ShowMOTD(client, "Challenges", url);
		}
		else if (StrEqual(item, "Sync"))
		{
			// Legacy pushed every progress row: now flush the counters and refetch.
			TitanAPI_FlushCounters(client, true);
			TitanAPI_RefreshPlayer(client, "challenges,community");
			g_bSyncRequested[client] = true;
			PrintHintText(client, "Challenges Pushed.");
			Menus_Main(client);
		}
		else if (StrEqual(item, "Community"))
		{
			Menus_Main(client);
		}
		else if (StrEqual(item, "Pinned"))
		{
			g_iView[client] = CHALLENGES_VIEW_PINNED;
			Menus_Pinned(client);
		}
		else if (StrEqual(item, "Local"))
		{
			g_iView[client] = CHALLENGES_VIEW_LOCAL;
			Menus_Local(client);
		}
		else if (StrEqual(item, "Active"))
		{
			Menus_Categories(client);
		}
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		FakeClientCommandEx(client, "sm_today");
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/* ------------------------------ pinned / local ------------------------------ */

static void Menus_List(int client, int view, int first)
{
	Menu menu = new Menu(Menus_ListHandler);
	if (view == CHALLENGES_VIEW_PINNED)
	{
		menu.SetTitle("Challenges -> Pinned\n(select to unpin)\n \n");
	}
	else
	{
		menu.SetTitle("Challenges -> Local\n(these challenges can be progressed on the current map)\n \n");
	}
	char line[256];
	for (int i = 0; i < Cache_Count(client); i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		bool listed = view == CHALLENGES_VIEW_PINNED ? slot.pinned : slot.local;
		if (listed)
		{
			Challenges_FormatLine(client, slot, view == CHALLENGES_VIEW_PINNED, line, sizeof(line));
			menu.AddItem(slot.id, line);
		}
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", view == CHALLENGES_VIEW_PINNED ? "You have no pinned challenges." : "There are no local challenges.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

void Menus_Pinned(int client, int first = 0)
{
	Menus_List(client, CHALLENGES_VIEW_PINNED, first);
}

void Menus_Local(int client, int first = 0)
{
	Menus_List(client, CHALLENGES_VIEW_LOCAL, first);
}

public int Menus_ListHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char id[32];
		menu.GetItem(param, id, sizeof(id));
		Menus_TogglePin(client, id, menu.Selection);
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Menus_Main(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/* --------------------------- categories / sets ----------------------------- */

void Menus_Categories(int client)
{
	Menu menu = new Menu(Menus_CategoriesHandler);
	menu.SetTitle("Challenges -> Active\n \n");
	StringMap seen = new StringMap();
	char name[128];
	for (int i = 0; i < Cache_Count(client); i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		if (slot.categoryId[0] == '\0' || !seen.SetValue(slot.categoryId, 1, false))
		{
			continue;
		}
		Cache_CatalogName(slot.categoryId, "Challenges", name, sizeof(name));
		menu.AddItem(slot.categoryId, name);
	}
	delete seen;
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "You have no active challenges.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menus_CategoriesHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		menu.GetItem(param, g_sViewCategory[client], sizeof(g_sViewCategory[]));
		Menus_Sets(client);
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Menus_Main(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

void Menus_Sets(int client)
{
	char category[128], description[256];
	Cache_CatalogName(g_sViewCategory[client], "Challenges", category, sizeof(category));
	Cache_CatalogDescription(g_sViewCategory[client], description, sizeof(description));
	Menu menu = new Menu(Menus_SetsHandler);
	menu.SetTitle("Challenges -> %s\n%s\n \n", category, description);
	StringMap seen = new StringMap();
	char name[128], line[512];
	for (int i = 0; i < Cache_Count(client); i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		if (!StrEqual(slot.categoryId, g_sViewCategory[client]) || !seen.SetValue(slot.setId, 1, false))
		{
			continue;
		}
		Cache_CatalogName(slot.setId, slot.setName, name, sizeof(name));
		Cache_CatalogDescription(slot.setId, description, sizeof(description));
		Format(line, sizeof(line), "%s\n%s\n \n", name, description);
		menu.AddItem(slot.setId, line);
	}
	delete seen;
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "You have no active challenges.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menus_SetsHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		menu.GetItem(param, g_sViewSet[client], sizeof(g_sViewSet[]));
		g_iView[client] = CHALLENGES_VIEW_SET;
		Menus_SetChallenges(client);
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Menus_Categories(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

void Menus_SetChallenges(int client, int first = 0)
{
	char category[128], set[128], description[256];
	Cache_CatalogName(g_sViewCategory[client], "Challenges", category, sizeof(category));
	Cache_CatalogName(g_sViewSet[client], "Challenge Pack", set, sizeof(set));
	Cache_CatalogDescription(g_sViewSet[client], description, sizeof(description));
	Menu menu = new Menu(Menus_SetChallengesHandler);
	menu.SetTitle("Challenges -> %s -> %s\n%s\n \n", category, set, description);
	char line[256];
	for (int i = 0; i < Cache_Count(client); i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		if (StrEqual(slot.setId, g_sViewSet[client]))
		{
			Challenges_FormatLine(client, slot, false, line, sizeof(line));
			menu.AddItem(slot.id, line);
		}
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "You have no active challenges.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

public int Menus_SetChallengesHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char id[32];
		menu.GetItem(param, id, sizeof(id));
		Menus_Actions(client, id);
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Menus_Sets(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/* --------------------------------- actions --------------------------------- */

void Menus_Actions(int client, const char[] id)
{
	ChallengeSlot slot;
	if (Cache_Find(client, id, slot) == -1)
	{
		Menus_SetChallenges(client);
		return;
	}
	Menu menu = new Menu(Menus_ActionsHandler);
	menu.SetTitle("What do you want to do with this challenge?");
	menu.AddItem(id, slot.pinned ? "Unpin Challenge" : "Pin Challenge");
	menu.AddItem("Cancel", "Cancel");
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menus_ActionsHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char item[32];
		menu.GetItem(param, item, sizeof(item));
		if (param == 0)
		{
			Menus_TogglePin(client, item, 0);
		}
		else
		{
			Menus_SetChallenges(client);
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/** Legacy Confirm_PinChallenge: toggle locally, emit `challenges.pin`, reopen the view. */
void Menus_TogglePin(int client, const char[] id, int first)
{
	ChallengeSlot slot;
	int pos = Cache_Find(client, id, slot);
	if (pos == -1)
	{
		return;
	}
	slot.pinned = !slot.pinned;
	g_hSlots[client].SetArray(pos, slot, sizeof(slot));

	JSONObject payload = new JSONObject();
	payload.SetString("userChallengeId", slot.id);
	payload.SetBool("pinned", slot.pinned);
	TitanAPI_Emit(client, TITAN_EV_CHALLENGES_PIN, payload, TITAN_EV_CHALLENGES_PIN_FLAGS);
	delete payload;

	if (slot.pinned)
	{
		PrintHintText(client, "Challenge pinned.\nOnly local challenges will appear in the pinned list on the right.");
	}
	else
	{
		PrintHintText(client, "Challenge unpinned.");
	}
	Panel_Refresh(client);

	switch (g_iView[client])
	{
		case CHALLENGES_VIEW_PINNED: Menus_Pinned(client, first);
		case CHALLENGES_VIEW_LOCAL: Menus_Local(client, first);
		default: Menus_SetChallenges(client);
	}
}
