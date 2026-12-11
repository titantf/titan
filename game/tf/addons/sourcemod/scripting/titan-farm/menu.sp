// titan-farm: the farm menu. Status (crop, stage, drips, next drip) from the
// server's farm state, then water 1 / 10 / all, harvest, or plant a seed from
// the bag. The menu is redrawn from every answer the server sends.

void Menu_Load(int client)
{
	char steamId[32], path[64];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Farm_Unavailable(client);
		return;
	}
	Format(path, sizeof(path), "/players/%s/farm", steamId);
	StringMap query = new StringMap();
	TitanAPI_Get(path, query, Menu_OnLoaded, GetClientUserId(client));
	delete query;
}

public void Menu_OnLoaded(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (!Farm_IsHuman(client))
	{
		return;
	}
	if (httpStatus != 200 || body == null)
	{
		Farm_Unavailable(client);
		return;
	}
	Menu_Show(client, view_as<JSONObject>(body));
}

/** "Med Cabbage - Tree (45%)" or "Nothing planted". */
static void Menu_CropLine(JSONObject state, char[] out, int maxlen)
{
	if (!state.GetBool("hasCrop"))
	{
		strcopy(out, maxlen, "Nothing planted. Plant a seed!");
		return;
	}
	char name[FARM_NAME_LEN], stage[16];
	state.GetString("cropName", name, sizeof(name));
	state.GetString("stageName", stage, sizeof(stage));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	TitanAPI_SanitizeRemoteText(stage, sizeof(stage));
	Format(out, maxlen, "%s - %s (%d%%, %d/%d water)", name, stage,
		state.GetInt("progressPct"), state.GetInt("water"), state.GetInt("waterNeeded"));
}

/** "Drips: 42/50, next in 3m" (or "full"). */
static void Menu_DripLine(JSONObject state, char[] out, int maxlen)
{
	int drips = state.GetInt("drips");
	int cap = state.GetInt("dripCap");
	int next = state.GetInt("nextDripIn");
	if (next <= 0)
	{
		Format(out, maxlen, "Drips: %d/%d (full)", drips, cap);
		return;
	}
	char wait[32], full[32];
	Titan_DurationToString(next, wait, sizeof(wait));
	Titan_DurationToString(state.GetInt("fullIn"), full, sizeof(full));
	Format(out, maxlen, "Drips: %d/%d, next in %s (full in %s)", drips, cap, wait, full);
}

void Menu_Show(int client, JSONObject state)
{
	Farm_StoreSeeds(client, state);
	char crop[128], drips[96], week[64], paid[24], cap[24];
	Menu_CropLine(state, crop, sizeof(crop));
	Menu_DripLine(state, drips, sizeof(drips));
	Titan_FormatCredits(state.GetInt("weekPaidCents"), paid, sizeof(paid));
	Titan_FormatCredits(state.GetInt("weekCapCents"), cap, sizeof(cap));
	Format(week, sizeof(week), "This week: %s of %s", paid, cap);

	bool hasCrop = state.GetBool("hasCrop");
	bool canHarvest = state.GetBool("canHarvest");
	bool canWater = hasCrop && !canHarvest && state.GetInt("drips") > 0;
	int draw = g_Pending[client] ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT;

	Menu menu = new Menu(Menu_Handler);
	menu.SetTitle("Titan Farm\n%s\n%s\n%s\n ", crop, drips, week);
	menu.AddItem("w1", "Water 1 drip", canWater ? draw : ITEMDRAW_DISABLED);
	menu.AddItem("w10", "Water 10 drips", canWater ? draw : ITEMDRAW_DISABLED);
	menu.AddItem("wall", "Water all", canWater ? draw : ITEMDRAW_DISABLED);
	menu.AddItem("harvest", "Harvest", canHarvest ? draw : ITEMDRAW_DISABLED);
	menu.AddItem("plant", "Plant a seed", hasCrop ? ITEMDRAW_DISABLED : draw);
	menu.AddItem("refresh", "Refresh");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_Handler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action != MenuAction_Select)
	{
		return 0;
	}
	char info[16];
	menu.GetItem(param, info, sizeof(info));
	if (StrEqual(info, "w1"))
	{
		Actions_Water(client, "one");
	}
	else if (StrEqual(info, "w10"))
	{
		Actions_Water(client, "ten");
	}
	else if (StrEqual(info, "wall"))
	{
		Actions_Water(client, "all");
	}
	else if (StrEqual(info, "harvest"))
	{
		Actions_Harvest(client);
	}
	else if (StrEqual(info, "plant"))
	{
		Menu_ShowSeeds(client);
	}
	else
	{
		Menu_Load(client);
	}
	return 0;
}

void Menu_ShowSeeds(int client)
{
	Menu menu = new Menu(Menu_SeedHandler);
	menu.SetTitle("Plant a seed\n ");
	char label[80];
	for (int i = 0; i < FARM_CROPS; i++)
	{
		if (g_SeedCount[client][i] > 0)
		{
			Format(label, sizeof(label), "%s (x%d)", g_SeedName[client][i], g_SeedCount[client][i]);
			menu.AddItem(g_SeedId[client][i], label);
		}
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No seeds. Find them by playing or buy them on titan.tf/arcade/farm", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_SeedHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Menu_Load(client);
	}
	else if (action == MenuAction_Select)
	{
		char cropId[FARM_ID_LEN];
		menu.GetItem(param, cropId, sizeof(cropId));
		if (cropId[0] != '\0')
		{
			Actions_Plant(client, cropId);
		}
	}
	return 0;
}
