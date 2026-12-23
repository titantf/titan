// titan-challenges: the Campaign contracts page of the one contracts menu
// (#1269, names from #62; legacy titan/challenge/command.sp, menu.sp, local.sp,
// pin.sp, action.sp). !challenges, !challenge and !cha open it, and the
// !contracts hub (titan-contracts) links here. Categories and packs are named
// from GET /challenges/catalog (cached by titan-api); the lists come from the
// player's snapshot objectives, so menus open instantly. One short line per
// contract (TITAN_MENU_WIDTH); its pack, time left and pin are on its own page.
// Sync runs in the background only: no Force Sync entry (#1250).

#define MENUS_PATH "Contracts -> Campaign contracts"

void Menus_Init()
{
	RegConsoleCmd("sm_cha", Command_Challenges, "Open your campaign contracts.");
	RegConsoleCmd("sm_challenge", Command_Challenges, "Open your campaign contracts.");
	RegConsoleCmd("sm_challenges", Command_Challenges, "Open your campaign contracts.");
}

public Action Command_Challenges(int client, int args)
{
	float started = GetEngineTime();
	if (!Challenges_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (!g_bApi)
	{
		Titan_PrintToChat(client, "Campaign contracts are unavailable right now.");
		return Plugin_Handled;
	}
	Menus_Main(client);
	// Slots and catalog names are plugin memory: nothing waits on the backend (#41).
	TitanPerf_Log("challenge", "cache", started);
	return Plugin_Handled;
}

/** "Campaign contracts -> <name>", cut to fit one line. */
static void Menus_Path(const char[] name, char[] out, int maxlen)
{
	char fit[64];
	TitanMenu_Fit(fit, sizeof(fit), name, 20);
	FormatEx(out, maxlen, "Campaign contracts -> %s", fit);
}

/** A description under a header: wrapped to the menu width, at most `maxlen`. */
static void Menus_About(const char[] text, char[] out, int maxlen)
{
	out[0] = '\0';
	if (text[0] != '\0')
	{
		Titan_WrapText(text, out, maxlen, TITAN_MENU_WIDTH);
	}
}

void Menus_Main(int client)
{
	int pinned = 0, local = 0, total = Cache_Count(client);
	for (int i = 0; i < total; i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		pinned += slot.pinned ? 1 : 0;
		local += slot.local ? 1 : 0;
	}
	char line[64];
	Menu menu = new Menu(Menus_MainHandler);
	Format(line, sizeof(line), "%d active · %d on this map", total, local);
	TitanMenu_SetTitle(menu, MENUS_PATH, line);
	Format(line, sizeof(line), "Tracked (★%d)", pinned);
	menu.AddItem("Pinned", line);
	Format(line, sizeof(line), "On this map (%d)", local);
	menu.AddItem("Local", line);
	Format(line, sizeof(line), "All packs (%d/%d)", total, CHALLENGES_MAX);
	menu.AddItem("Active", line);
	Community_FormatLine(line, sizeof(line));
	menu.AddItem("Community", line);
	menu.AddItem("Web", "Open on titan.tf");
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
			Titan_ShowSite(client, "Campaign contracts", url);
		}
		else if (StrEqual(item, "Community"))
		{
			Menus_Community(client);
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
		// Back to the !contracts hub (titan-contracts), else !today.
		FakeClientCommandEx(client, CommandExists("sm_contracts") ? "sm_contracts" : "sm_today");
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/* ------------------------------ community goal ------------------------------ */

static void Menus_Community(int client)
{
	char about[384];
	Community_FormatAbout(client, about, sizeof(about));
	Menu menu = new Menu(Menus_CommunityHandler);
	TitanMenu_SetTitle(menu, "Campaign contracts -> Community", about);
	menu.AddItem("", "Back to campaign contracts");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menus_CommunityHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select || (action == MenuAction_Cancel && param == MenuCancel_ExitBack))
	{
		Menus_Main(client);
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
		TitanMenu_SetTitle(menu, "Campaign contracts -> Tracked", "On the side panel, on maps\nwhere they can progress.");
	}
	else
	{
		TitanMenu_SetTitle(menu, "Campaign contracts -> This map", "These can progress here.");
	}
	char line[128];
	for (int i = 0; i < Cache_Count(client); i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		bool listed = view == CHALLENGES_VIEW_PINNED ? slot.pinned : slot.local;
		if (listed)
		{
			Challenges_FormatLine(client, slot, line, sizeof(line));
			menu.AddItem(slot.id, line);
		}
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", view == CHALLENGES_VIEW_PINNED ? "None tracked yet." : "None on this map.", ITEMDRAW_DISABLED);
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
		Menus_Actions(client, id);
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

/* --------------------------- categories / packs ---------------------------- */

void Menus_Categories(int client)
{
	Menu menu = new Menu(Menus_CategoriesHandler);
	TitanMenu_SetTitle(menu, "Campaign contracts -> All packs");
	StringMap seen = new StringMap();
	char name[128], line[64];
	for (int i = 0; i < Cache_Count(client); i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		if (slot.categoryId[0] == '\0' || !seen.SetValue(slot.categoryId, 1, false))
		{
			continue;
		}
		Cache_CatalogName(slot.categoryId, "Campaign", name, sizeof(name));
		TitanMenu_Fit(line, sizeof(line), name);
		menu.AddItem(slot.categoryId, line);
	}
	delete seen;
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No campaign contracts yet.", ITEMDRAW_DISABLED);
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
	char category[128], description[256], path[96], about[256];
	Cache_CatalogName(g_sViewCategory[client], "Campaign", category, sizeof(category));
	Cache_CatalogDescription(g_sViewCategory[client], description, sizeof(description));
	Menus_Path(category, path, sizeof(path));
	Menus_About(description, about, sizeof(about));
	Menu menu = new Menu(Menus_SetsHandler);
	TitanMenu_SetTitle(menu, path, about);
	StringMap seen = new StringMap();
	char name[128], line[64];
	for (int i = 0; i < Cache_Count(client); i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		if (!StrEqual(slot.categoryId, g_sViewCategory[client]) || !seen.SetValue(slot.setId, 1, false))
		{
			continue;
		}
		Cache_CatalogName(slot.setId, slot.setName, name, sizeof(name));
		TitanMenu_Fit(line, sizeof(line), name);
		menu.AddItem(slot.setId, line);
	}
	delete seen;
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No campaign contracts yet.", ITEMDRAW_DISABLED);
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
	char set[128], description[256], path[96], about[256];
	Cache_CatalogName(g_sViewSet[client], "Pack", set, sizeof(set));
	Cache_CatalogDescription(g_sViewSet[client], description, sizeof(description));
	Menus_Path(set, path, sizeof(path));
	Menus_About(description, about, sizeof(about));
	Menu menu = new Menu(Menus_SetChallengesHandler);
	TitanMenu_SetTitle(menu, path, about);
	char line[128];
	for (int i = 0; i < Cache_Count(client); i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		if (StrEqual(slot.setId, g_sViewSet[client]))
		{
			Challenges_FormatLine(client, slot, line, sizeof(line));
			menu.AddItem(slot.id, line);
		}
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No campaign contracts yet.", ITEMDRAW_DISABLED);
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

/** Back from a contract's page: the list it was picked from. */
static void Menus_BackToView(int client)
{
	switch (g_iView[client])
	{
		case CHALLENGES_VIEW_PINNED: Menus_Pinned(client);
		case CHALLENGES_VIEW_LOCAL: Menus_Local(client);
		default: Menus_SetChallenges(client);
	}
}

/* ------------------------------ contract page ------------------------------- */

/** One campaign contract: its whole name, pack, progress, time left and pin. */
void Menus_Actions(int client, const char[] id)
{
	ChallengeSlot slot;
	if (Cache_Find(client, id, slot) == -1)
	{
		Menus_BackToView(client);
		return;
	}
	char about[384], packName[128], pack[64], extra[192], progress[16], goal[16], left[48];
	Titan_WrapText(slot.name, about, sizeof(about), TITAN_MENU_WIDTH);
	Cache_CatalogName(slot.setId, slot.setName, packName, sizeof(packName));
	TitanMenu_Fit(pack, sizeof(pack), packName, TITAN_MENU_WIDTH - 6);
	Objective_Number(Challenges_Current(client, slot), progress, sizeof(progress));
	Objective_Number(slot.goal, goal, sizeof(goal));
	left[0] = '\0';
	if (slot.expiresAt > 0)
	{
		char ends[32];
		Objective_TimeToString(slot.expiresAt - TitanAPI_Now(), ends, sizeof(ends));
		FormatEx(left, sizeof(left), "\nEnds in %s", ends);
	}
	FormatEx(extra, sizeof(extra), "\n \nPack: %s\nProgress: %s/%s%s%s", pack, progress, goal, left,
		slot.local ? "" : "\nNot on this map");
	StrCat(about, sizeof(about), extra);

	Menu menu = new Menu(Menus_ActionsHandler);
	TitanMenu_SetTitle(menu, "Contracts -> Campaign contract", about);
	menu.AddItem(id, slot.pinned ? "Untrack (hide from side panel)" : "Track (show on side panel)");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menus_ActionsHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char id[32];
		menu.GetItem(param, id, sizeof(id));
		Menus_TogglePin(client, id);
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Menus_BackToView(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/**
 * Legacy Confirm_PinChallenge, now Track / Untrack (#748): toggle locally, emit
 * `challenges.pin` (the server keeps the tracked list and `pinned` together),
 * reopen the page.
 */
void Menus_TogglePin(int client, const char[] id)
{
	float started = GetEngineTime();
	ChallengeSlot slot;
	int pos = Cache_Find(client, id, slot);
	if (pos == -1)
	{
		return;
	}
	if (!slot.pinned && g_bApi && TitanTracking_Count(client) >= TITAN_TRACK_MAX)
	{
		// The side panel is full: say so now, a star that is not shown would lie (#1269).
		TitanTracking_Refused(client, "TRACK_LIMIT");
		Menus_Actions(client, id);
		return;
	}
	slot.pinned = !slot.pinned;
	g_hSlots[client].SetArray(pos, slot, sizeof(slot));

	JSONObject payload = new JSONObject();
	payload.SetString("userChallengeId", slot.id);
	payload.SetBool("pinned", slot.pinned);
	TitanAPI_Emit(client, TITAN_EV_CHALLENGES_PIN, payload, TITAN_EV_CHALLENGES_PIN_FLAGS);
	delete payload;
	// Also in the local snapshot: a `challenges` update (progress) before the
	// debounced event is applied re-reads `pinned` and would flip it back (#41).
	// A refusal refreshes the section (TitanAPI_OnEventResult).
	TitanTracking_PatchLocal(client, "challenge", slot.id, slot.pinned);
	char path[48];
	Format(path, sizeof(path), "challenges.items.%d", slot.index);
	JSONObject patch = new JSONObject();
	patch.SetBool("pinned", slot.pinned);
	TitanAPI_PatchLocal(client, path, patch);
	delete patch;
	TitanTracking_Hint(client, slot.pinned, slot.local);
	Panel_Refresh(client);
	Menus_Actions(client, id);
	TitanPerf_Log("challenge-pin", "cache", started);
}
