// titan-mvm auto-upgrade: the menu of the player's own upgrade order (titantf/titan#1327). Used by
// autoupgrade.sp; the website has the same choices on Settings > Game.
//
//   sm_upgradeorder   players: what auto-upgrade buys first, for each class
//
// The first page has weapons, body and canteen in the order they are bought. Each opens its upgrades: a
// press gives an upgrade the next number, another press takes it back.

static const char s_OrderGroupNames[][] = { "Weapons", "Body", "Canteen" };

// The classes as TF2's class menu has them.
static const int s_iOrderClasses[] = { 1, 3, 7, 4, 6, 9, 5, 2, 8 };

static int s_iOrderMenuClass[MAXPLAYERS + 1];
static int s_iOrderMenuGroup[MAXPLAYERS + 1];
static bool s_bOrderMenuSaved[MAXPLAYERS + 1];

public Action Command_UpgradeOrder(int client, int args)
{
	if (client == 0)
	{
		ReplyToCommand(client, "[titan-mvm] Players choose their upgrade order in game.");
		return Plugin_Handled;
	}
	if (AutoUpgrade_IsOff(client))
	{
		Titan_PrintToChat(client, AUTO_TEXT_ORDER_WAITS);
	}
	AutoOrder_Open(client);
	return Plugin_Handled;
}

/** The class the player plays, or the list of classes for who plays none. */
void AutoOrder_Open(int client)
{
	s_bOrderMenuSaved[client] = false;
	int class = view_as<int>(TF2_GetPlayerClass(client));
	if (class < 1 || class >= sizeof(g_hAutoPlans))
	{
		AutoOrder_ShowClasses(client, false);
		return;
	}
	s_iOrderMenuClass[client] = class;
	AutoOrder_ShowMain(client);
}

static void AutoOrder_ClassTitle(int class, char[] out, int size)
{
	strcopy(out, size, g_AutoClassNames[class]);
	out[0] = CharToUpper(out[0]);
}

static void AutoOrder_ShowMain(int client)
{
	int class = s_iOrderMenuClass[client];
	char title[16], text[64], info[8];
	AutoOrder_ClassTitle(class, title, sizeof(title));
	AutoOrder order;
	bool own = AutoOrder_Of(client, class, order);
	bool grouped = order.groups[0] != '\0';
	if (grouped)
	{
		strcopy(text, sizeof(text), "Your order, bought from the top");
	}
	else
	{
		strcopy(text, sizeof(text), own ? "Your picks first, then Titan's order" : "Titan's order. Pick what comes first");
	}
	Menu menu = new Menu(AutoOrder_OnMain);
	Titan_MenuTitle(menu, "Upgrade order: %s\n%s", title, text);
	for (int i = 0; i < AUTO_ORDER_GROUPS; i++)
	{
		int group = grouped ? AutoOrder_GroupIndex(order.groups[i]) : i;
		int picked = AutoOrder_PickedIn(class, order, group);
		IntToString(group, info, sizeof(info));
		strcopy(text, sizeof(text), s_OrderGroupNames[group]);
		if (picked > 0)
		{
			Format(text, sizeof(text), "%s (%d picked)", text, picked);
		}
		menu.AddItem(info, text);
	}
	menu.AddItem("class", "Another class");
	menu.AddItem("reset", "Back to Titan's order", own ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	menu.Display(client, MENU_TIME_FOREVER);
}

/** How many upgrades of a group the player picked. */
static int AutoOrder_PickedIn(int class, AutoOrder order, int group)
{
	int picked = 0;
	ArrayList steps = AutoOrder_Steps(class);
	AutoStep step;
	for (int s = 0; s < steps.Length; s++)
	{
		steps.GetArray(s, step);
		picked += AutoUpgrade_GroupOf(step.slot) == group && !AutoOrder_Again(steps, s) && AutoOrder_PickAt(order, AutoOrder_StepId(step)) != -1 ? 1 : 0;
	}
	delete steps;
	return picked;
}

public int AutoOrder_OnMain(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		AutoOrder_Closed(client, item);
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, "class"))
		{
			AutoOrder_ShowClasses(client, true);
		}
		else if (StrEqual(info, "reset"))
		{
			AutoOrder order;
			AutoOrder_Read("", order);
			AutoOrder_MenuSave(client, order);
			AutoOrder_ShowMain(client);
		}
		else
		{
			s_iOrderMenuGroup[client] = StringToInt(info);
			AutoOrder_ShowGroup(client, 0);
		}
	}
	return 0;
}

static void AutoOrder_ShowGroup(int client, int first)
{
	int class = s_iOrderMenuClass[client], group = s_iOrderMenuGroup[client];
	char title[16], text[192], name[AUTO_NAME_LEN + 8], info[8], slot[12], rest[32];
	AutoOrder_ClassTitle(class, title, sizeof(title));
	AutoOrder order;
	AutoOrder_Of(client, class, order);
	Menu menu = new Menu(AutoOrder_OnGroup);
	Titan_MenuTitle(menu, "%s: %s\nNumbers are bought first.\nSkipped ones only if picked.", title, s_OrderGroupNames[group]);
	menu.ExitBackButton = true;
	FormatEx(text, sizeof(text), "%s before the rest", s_OrderGroupNames[group]);
	menu.AddItem("first", text, AutoOrder_GroupIndex(order.groups[0]) == group ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	char kind[8];
	AutoUpgrade_ListKind(kind, sizeof(kind));
	bool stockList = !StrEqual(kind, "MA"); // the Machine Attacks lists skip fewer, as in autoupgrade-rest.sp (#4175)
	ArrayList steps = AutoOrder_Steps(class);
	AutoStep step;
	for (int s = 0; s < steps.Length; s++)
	{
		steps.GetArray(s, step);
		int id = AutoOrder_StepId(step);
		int pick = AutoOrder_PickAt(order, id);
		// The extended ones only on a map that has them, or to take a pick back (#1640).
		if (AutoUpgrade_GroupOf(step.slot) != group || AutoOrder_Again(steps, s) || (step.more && !UpExt_On() && pick == -1))
		{
			continue;
		}
		AutoName_Of(step.attr, name, sizeof(name));
		name[0] = CharToUpper(name[0]);
		slot[0] = '\0';
		if (group == AUTO_GROUP_ITEM)
		{
			AutoUpgrade_SlotName(step.slot, slot, sizeof(slot));
			if (step.slot == 5)
			{
				strcopy(slot, sizeof(slot), "buildings");
			}
		}
		bool skipped = pick == -1 && (AutoNever_Is(class, step.attr, stockList) || (step.more && AutoMore_Never(class, step.attr)));
		rest[0] = '\0';
		if (slot[0] != '\0' || skipped)
		{
			FormatEx(rest, sizeof(rest), "(%s%s%s)", slot, slot[0] != '\0' && skipped ? ", " : "", skipped ? "skipped" : "");
		}
		if (pick != -1)
		{
			Format(name, sizeof(name), "[%d] %s", pick + 1, name);
		}
		MenuRow_Text(name, rest, text, sizeof(text));
		IntToString(id, info, sizeof(info));
		menu.AddItem(info, text);
	}
	delete steps;
	Titan_FitMenu(menu, "upgrade order menu");
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

public int AutoOrder_OnGroup(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack)
		{
			AutoOrder_ShowMain(client);
		}
		else
		{
			AutoOrder_Closed(client, item);
		}
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		AutoOrder order;
		AutoOrder_Of(client, s_iOrderMenuClass[client], order);
		if (StrEqual(info, "first"))
		{
			AutoOrder_First(order, s_iOrderMenuGroup[client]);
			AutoOrder_MenuSave(client, order);
		}
		else if (AutoOrder_Toggle(order, StringToInt(info)))
		{
			AutoOrder_MenuSave(client, order);
		}
		else
		{
			Titan_PrintToChat(client, "You can pick %d upgrades per class. Take one back first.", AUTO_ORDER_PICKS);
		}
		AutoOrder_ShowGroup(client, menu.Selection);
	}
	return 0;
}

/** `back`: opened from a class's order, where Back returns to. */
static void AutoOrder_ShowClasses(int client, bool back)
{
	Menu menu = new Menu(AutoOrder_OnClass);
	Titan_MenuTitle(menu, "Upgrade order: pick a class");
	char title[16], text[32], info[8];
	AutoOrder order;
	for (int i = 0; i < sizeof(s_iOrderClasses); i++)
	{
		AutoOrder_ClassTitle(s_iOrderClasses[i], title, sizeof(title));
		FormatEx(text, sizeof(text), "%s%s", title, AutoOrder_Of(client, s_iOrderClasses[i], order) ? " (your order)" : "");
		IntToString(s_iOrderClasses[i], info, sizeof(info));
		menu.AddItem(info, text);
	}
	menu.ExitBackButton = back;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int AutoOrder_OnClass(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack)
		{
			AutoOrder_ShowMain(client);
		}
		else
		{
			AutoOrder_Closed(client, item);
		}
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		s_iOrderMenuClass[client] = StringToInt(info);
		AutoOrder_ShowMain(client);
	}
	return 0;
}

static void AutoOrder_MenuSave(int client, AutoOrder order)
{
	AutoOrder_Save(client, s_iOrderMenuClass[client], order);
	s_bOrderMenuSaved[client] = true;
}

/** Told once, when the menu goes away after a change. */
static void AutoOrder_Closed(int client, int reason)
{
	if (!s_bOrderMenuSaved[client] || reason == MenuCancel_Disconnected || !IsClientInGame(client))
	{
		return;
	}
	s_bOrderMenuSaved[client] = false;
	char text[AUTO_ORDER_LEN];
	Titan_PrintToChat(client, AutoOrder_Text(client, text, sizeof(text))
		? "Your upgrade order is saved. Auto-upgrade buys by it from now on."
		: "Auto-upgrade buys by your order until you leave the server.");
}
