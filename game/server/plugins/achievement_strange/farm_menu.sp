// The menu of `!farmshop` (titantf/titan#1754): the perks, their page, and the question before a purchase. Each says
// what there is to shoot now and whether strange weapons count it (#1950). A whole menu has room for 512 bytes.
// Buying, choosing and the time left are in farm_shop.sp.

static int s_iPage[MAXPLAYERS + 1];      // the pool whose page is open

public Action Command_FarmShop(int client, int args)
{
	if (client == 0 || !IsIdleServer())
	{
		ReplyToCommand(client, "%s!farmshop works on the Idle server only.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (!FarmPerks_Ready())
	{
		Titan_PrintToChat(client, "The farm shop is closed right now.");
		return Plugin_Handled;
	}
	if (!g_Farm[client].loaded)
	{
		Titan_PrintToChat(client, "Your farm time is still loading. Try again in a moment.");
		return Plugin_Handled;
	}
	FarmShop_ReadSoon(client); // the gems may have changed
	FarmShop_Menu(client);
	return Plugin_Handled;
}

static bool FarmShop_HasTime(int client, int pool)
{
	return g_Farm[client].plus || g_iFarmLeft[client][FARM_POOL_ALL] > 0 || g_iFarmLeft[client][pool] > 0;
}

static bool FarmShop_IsOn(int client, int pool)
{
	int bits = pool == FARM_POOL_ALL ? FARM_ALL_PERKS : 1 << (pool - 1);
	return (g_Farm[client].mask & bits) == bits;
}

/** The targets a player can shoot now, in two short lines. */
static void FarmShop_Targets(int client, char[] out, int maxlen)
{
	bool ours;
	int players = FarmTarget_Count(client, ours);
	Farm_TargetText(players, ours, out, maxlen);
}

void FarmShop_Menu(int client)
{
	char head[96], line[64], id[4], time[24], targets[64], kills[64];
	if (g_Farm[client].plus)
	{
		strcopy(head, sizeof(head), "Included with your Titan+");
	}
	else
	{
		Titan_FormatNumber(g_Farm[client].gems, time, sizeof(time));
		Format(head, sizeof(head), "You have %s gems\nFree with Titan+", time);
	}
	Menu menu = new Menu(MenuHandler_FarmShop);
	FarmShop_Targets(client, targets, sizeof(targets));
	bool counts = g_Farm[client].killsAll > 0 || FarmTarget_Find() != 0; // else our own target has not been here
	if (counts)
	{
		Titan_FormatNumber(g_Farm[client].killsAll, kills, sizeof(kills));
		Format(kills, sizeof(kills), "\nTarget kills: %s (%d this visit)", kills, g_Farm[client].kills);
	}
	Titan_MenuTitle(menu, "Farm Shop\n%s\n%s%s", head, targets, kills);
	for (int pool = 0; pool < FARM_POOLS; pool++)
	{
		strcopy(line, sizeof(line), g_sFarmPoolNames[pool]);
		if (pool != FARM_POOL_ALL && FarmShop_HasTime(client, pool))
		{
			Format(line, sizeof(line), "%s: %s", line, FarmShop_IsOn(client, pool) ? "on" : "off");
		}
		if (!g_Farm[client].plus && g_iFarmLeft[client][pool] > 0)
		{
			Farm_Clock(g_iFarmLeft[client][pool], time, sizeof(time));
			Format(line, sizeof(line), "%s (%s)", line, time);
		}
		IntToString(pool, id, sizeof(id));
		menu.AddItem(id, line);
	}
	if (counts)
	{
		menu.AddItem("top", "Top 10 target kills");
	}
	menu.Pagination = MENU_NO_PAGINATION; // eight lines on one page
	menu.ExitButton = true;               // the line above took it away
	menu.Display(client, MENU_TIME_FOREVER);
}

public int MenuHandler_FarmShop(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		char id[4];
		menu.GetItem(item, id, sizeof(id));
		if (StrEqual(id, "top"))
		{
			FarmTop_Open(client);
		}
		else
		{
			FarmShop_Page(client, StringToInt(id));
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

void FarmShop_Page(int client, int pool)
{
	if (!IsIdleServer())
	{
		return;
	}
	s_iPage[client] = pool;
	char left[64], time[24], gems[16], line[64], id[16], targets[64];
	if (g_Farm[client].plus)
	{
		strcopy(left, sizeof(left), "Included with your Titan+");
	}
	else
	{
		Farm_LeftText(pool, g_iFarmLeft[client], left, sizeof(left));
	}
	Menu menu = new Menu(MenuHandler_FarmPage);
	FarmShop_Targets(client, targets, sizeof(targets));
	Titan_MenuTitle(menu, "Farm Shop -> %s\n%s\n%s\n%s", g_sFarmPoolNames[pool], g_sFarmPoolTexts[pool], left, targets);
	if (FarmShop_HasTime(client, pool))
	{
		menu.AddItem("switch", FarmShop_IsOn(client, pool) ? "Turn off" : "Turn on");
	}
	if (pool == FarmPerk_Rate + 1)
	{
		Format(line, sizeof(line), "Speed: %dx", g_Farm[client].rate);
		menu.AddItem("rate", line);
	}
	if (pool == FarmPerk_Teleport + 1 && FarmShop_HasTime(client, pool))
	{
		menu.AddItem("spot", "Go to the targets now");
	}
	for (int i = 0; i < sizeof(g_iFarmMinutes) && !g_Farm[client].plus; i++)
	{
		Farm_MinutesText(g_iFarmMinutes[i], time, sizeof(time));
		Titan_FormatNumber(Farm_Cost(pool, g_iFarmMinutes[i]), gems, sizeof(gems));
		Format(line, sizeof(line), "%s: %s gems", time, gems);
		Format(id, sizeof(id), "buy%d", g_iFarmMinutes[i]);
		menu.AddItem(id, line);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int MenuHandler_FarmPage(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		FarmShop_Menu(client);
	}
	else if (action == MenuAction_Select)
	{
		char id[16];
		menu.GetItem(item, id, sizeof(id));
		int pool = s_iPage[client];
		if (strncmp(id, "buy", 3) == 0)
		{
			FarmShop_Confirm(client, pool, StringToInt(id[3]));
			return 0;
		}
		if (StrEqual(id, "spot"))
		{
			FarmSpot_Go(client);
			return 0;
		}
		if (StrEqual(id, "rate"))
		{
			FarmShop_Choose(client, g_Farm[client].mask, Farm_NextRate(g_Farm[client].rate));
		}
		else
		{
			int bits = pool == FARM_POOL_ALL ? FARM_ALL_PERKS : 1 << (pool - 1);
			int mask = g_Farm[client].mask;
			FarmShop_Choose(client, FarmShop_IsOn(client, pool) ? mask & ~bits : mask | bits, g_Farm[client].rate);
		}
		FarmShop_Page(client, pool);
	}
	return 0;
}

static void FarmShop_Confirm(int client, int pool, int minutes)
{
	char time[24], gems[16], id[16], targets[64];
	FarmShop_Targets(client, targets, sizeof(targets));
	Farm_MinutesText(minutes, time, sizeof(time));
	Titan_FormatNumber(Farm_Cost(pool, minutes), gems, sizeof(gems));
	Menu menu = new Menu(MenuHandler_FarmConfirm);
	Titan_MenuTitle(menu, "Farm Shop -> %s\nBuy %s for %s gems?\nIt runs only while you play here\n%s", g_sFarmPoolNames[pool], time, gems, targets);
	IntToString(minutes, id, sizeof(id));
	menu.AddItem(id, "Buy");
	menu.AddItem("0", "Cancel");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int MenuHandler_FarmConfirm(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		FarmShop_Page(client, s_iPage[client]);
	}
	else if (action == MenuAction_Select)
	{
		char id[16];
		menu.GetItem(item, id, sizeof(id));
		int minutes = StringToInt(id);
		if (minutes > 0)
		{
			FarmShop_Buy(client, s_iPage[client], minutes);
		}
		else
		{
			FarmShop_Page(client, s_iPage[client]);
		}
	}
	return 0;
}
