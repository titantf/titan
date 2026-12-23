// The Daily contracts page of the one contracts menu (#1269, names from #62;
// legacy titan/quest/{command,action,replace}.sp): !quest, !quests, !q and
// !mycontracts open it, and the !contracts hub (titan-contracts) links here.
// One short line per contract (TITAN_MENU_WIDTH); the wrapped description,
// progress and reward are on the contract's own page with track, replace and
// report. Side contracts (solo, daily-capped extras) sit on this page too:
// their list lives in titan-contracts ("sm_contracts side").

void Menu_Init()
{
	RegConsoleCmd("sm_mycontracts", Command_MyContracts, "Open your daily contracts.");
	RegConsoleCmd("sm_q", Command_MyContracts, "Open your daily contracts.");
	RegConsoleCmd("sm_quest", Command_MyContracts, "Open your daily contracts.");
	RegConsoleCmd("sm_quests", Command_MyContracts, "Open your daily contracts.");
}

#define MENU_PATH "Contracts -> Daily contracts"

/** From the quest slots in memory (the `quests` snapshot section): no request (#41). */
public Action Command_MyContracts(int client, int args)
{
	if (QL_IsHuman(client))
	{
		float started = GetEngineTime();
		Menu_ShowQuests(client);
		TitanPerf_Log("quest", "cache", started);
	}
	return Plugin_Handled;
}

/** "Milestone ●●○○○○": completions in the current milestone track (6). */
static void Menu_MilestoneTrack(int client, char[] out, int maxlen)
{
	strcopy(out, maxlen, "Milestone ");
	for (int i = 0; i < QUESTS_MILESTONE; i++)
	{
		StrCat(out, maxlen, i < g_iMilestone[client] ? "●" : "○");
	}
}

/** "6 of 8 slots"; "7 held (5 slots)" when Titan+ ended with more (#1548). */
static void Menu_Slots(int client, char[] out, int maxlen)
{
	int held = g_iQuestCount[client];
	int limit = g_iQuestLimit[client];
	if (held > limit)
	{
		FormatEx(out, maxlen, "%d held (%d slots)", held, limit);
	}
	else
	{
		FormatEx(out, maxlen, "%d of %d slots", held, limit);
	}
}

static void Menu_Reward(int index, char[] out, int maxlen)
{
	char xp[16];
	QL_Number(g_Quest[index].rewardXp, xp, sizeof(xp));
	if (g_Quest[index].rewardBattlepassXp > 0)
	{
		Format(out, maxlen, "%s XP + %d Pass XP", xp, g_Quest[index].rewardBattlepassXp);
	}
	else
	{
		char gems[16];
		QL_Number(g_Quest[index].rewardGems, gems, sizeof(gems));
		Format(out, maxlen, "%s XP + %s Gems", xp, gems);
	}
}

/** "★ Kill 10 robots as Heavy 3/10": one list line of TITAN_MENU_WIDTH. */
static void Menu_QuestLine(int index, char[] out, int maxlen)
{
	char progress[16], goal[16], count[40], name[QUEST_DESC_LEN];
	QL_Number(g_Quest[index].progress, progress, sizeof(progress));
	QL_Number(g_Quest[index].goal, goal, sizeof(goal));
	FormatEx(count, sizeof(count), "%s/%s", progress, goal);
	int width = TITAN_MENU_WIDTH - strlen(count) - (g_Quest[index].pinned ? 3 : 1);
	TitanMenu_Fit(name, sizeof(name), g_Quest[index].description, width < 12 ? 12 : width);
	FormatEx(out, maxlen, "%s%s %s", g_Quest[index].pinned ? "★ " : "", name, count);
}

/** Back from a page of this menu: the !contracts hub, else !today. */
static void Menu_Back(int client)
{
	if (CommandExists("sm_contracts"))
	{
		FakeClientCommand(client, "sm_contracts");
	}
	else if (CommandExists("sm_today"))
	{
		FakeClientCommand(client, "sm_today");
	}
}

void Menu_ShowQuests(int client)
{
	if (!g_bLoaded[client])
	{
		Titan_PrintToChat(client, "Your daily contracts are still loading. Try again in a moment.");
		return;
	}
	char track[64], slots[32], done[16], subtitle[128];
	Menu_MilestoneTrack(client, track, sizeof(track));
	Menu_Slots(client, slots, sizeof(slots));
	QL_Number(g_iCompleted[client], done, sizeof(done));
	FormatEx(subtitle, sizeof(subtitle), "%s\n%s · %s done", track, slots, done);

	Menu menu = new Menu(Menu_QuestsHandler, MenuAction_Select | MenuAction_Cancel | MenuAction_End);
	TitanMenu_SetTitle(menu, MENU_PATH, subtitle);

	char text[128];
	char info[8];
	// Pinned contracts first, marked ★ like on the side panel.
	for (int pass = 0; pass < 2; pass++)
	{
		for (int slot = 0; slot < QUESTS_MAX; slot++)
		{
			int index = Quest_Index(client, slot);
			if (!g_Quest[index].used || g_Quest[index].pinned != (pass == 0))
			{
				continue;
			}
			Menu_QuestLine(index, text, sizeof(text));
			IntToString(slot, info, sizeof(info));
			menu.AddItem(info, text);
		}
	}

	// Empty slots: one more contract every 3 hours.
	if (g_iQuestCount[client] < g_iQuestLimit[client])
	{
		char left[32];
		QL_Remaining(g_iNextDropAt[client] - Quest_Now(), left, sizeof(left));
		Format(text, sizeof(text), "Next contract in %s", left);
		menu.AddItem("", text, ITEMDRAW_DISABLED);
	}
	if (CommandExists("sm_contracts"))
	{
		menu.AddItem("side", "Side contracts");
	}
	menu.AddItem("web", "Open on titan.tf");

	menu.ExitBackButton = CommandExists("sm_contracts") || CommandExists("sm_today");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_QuestsHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, "web"))
		{
			char url[256];
			g_cvWebUrl.GetString(url, sizeof(url));
			Titan_ShowSite(client, "Daily contracts", url);
		}
		else if (StrEqual(info, "side"))
		{
			FakeClientCommand(client, "sm_contracts side");
		}
		else if (info[0] != '\0')
		{
			Menu_ShowActions(client, StringToInt(info));
		}
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Menu_Back(client);
	}
	return 0;
}

/** One contract's page: the whole description, progress, reward and actions. */
void Menu_ShowActions(int client, int slot)
{
	int index = Quest_Index(client, slot);
	if (slot < 0 || slot >= QUESTS_MAX || !g_Quest[index].used)
	{
		Menu_ShowQuests(client);
		return;
	}
	char about[384], reward[64], progress[16], goal[16], extra[160];
	Titan_WrapText(g_Quest[index].description, about, sizeof(about), TITAN_MENU_WIDTH);
	QL_Number(g_Quest[index].progress, progress, sizeof(progress));
	QL_Number(g_Quest[index].goal, goal, sizeof(goal));
	Menu_Reward(index, reward, sizeof(reward));
	FormatEx(extra, sizeof(extra), "\n \nProgress: %s/%s%s\nReward: %s", progress, goal, g_Quest[index].hard ? " (Hard)" : "", reward);
	StrCat(about, sizeof(about), extra);

	char info[8];
	Menu menu = new Menu(Menu_ActionsHandler, MenuAction_Select | MenuAction_Cancel | MenuAction_End);
	TitanMenu_SetTitle(menu, MENU_PATH, about);
	FormatEx(info, sizeof(info), "p%d", slot);
	menu.AddItem(info, g_Quest[index].pinned ? "Untrack (hide from side panel)" : "Track (show on side panel)");
	FormatEx(info, sizeof(info), "r%d", slot);
	if (Actions_CanReplace(client))
	{
		menu.AddItem(info, "Replace contract");
	}
	else
	{
		char left[32], text[64];
		QL_Remaining(g_iReplaceAvailableAt[client] - Quest_Now(), left, sizeof(left));
		FormatEx(text, sizeof(text), "Replace in %s", left);
		menu.AddItem(info, text, ITEMDRAW_DISABLED);
	}
	FormatEx(info, sizeof(info), "x%d", slot);
	menu.AddItem(info, "Report a problem");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_ActionsHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		int slot = StringToInt(info[1]);
		switch (info[0])
		{
			case 'p':
			{
				Actions_Pin(client, slot);
				Menu_ShowActions(client, slot);
			}
			case 'r': Menu_ShowReplaceConfirm(client, slot);
			case 'x': Actions_BeginReport(client, slot);
			default: Menu_ShowQuests(client);
		}
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Menu_ShowQuests(client);
	}
	return 0;
}

static void Menu_ShowReplaceConfirm(int client, int slot)
{
	if (!Actions_CanReplace(client))
	{
		Actions_PrintCooldown(client);
		Menu_ShowQuests(client);
		return;
	}
	char info[8];
	IntToString(slot, info, sizeof(info));
	Menu menu = new Menu(Menu_ReplaceConfirmHandler, MenuAction_Select | MenuAction_End);
	TitanMenu_SetTitle(menu, MENU_PATH, "Replace this contract?\nOne replace every 6 hours.");
	menu.AddItem(info, "Yes, replace it");
	menu.AddItem(info, "No, keep it");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_ReplaceConfirmHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		if (item == 0)
		{
			Menu_ShowReplaceGamemode(client, StringToInt(info));
		}
		else
		{
			Titan_PrintToChat(client, "Contract replacement cancelled.");
			Menu_ShowQuests(client);
		}
	}
	return 0;
}

static void Menu_ShowReplaceGamemode(int client, int slot)
{
	if (!Actions_CanReplace(client))
	{
		Actions_PrintCooldown(client);
		Menu_ShowQuests(client);
		return;
	}
	char info[8];
	IntToString(slot, info, sizeof(info));
	Menu menu = new Menu(Menu_ReplaceGamemodeHandler, MenuAction_Select | MenuAction_End);
	TitanMenu_SetTitle(menu, MENU_PATH, "New contract from which mode?");
	menu.AddItem(info, "Same game mode");
	menu.AddItem(info, "Any other game mode");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_ReplaceGamemodeHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		Actions_Replace(client, StringToInt(info), item == 0);
	}
	return 0;
}

/** Reopen the list one second after a replace (legacy Timer_Quests). */
public Action Timer_ReopenQuests(Handle timer, int userId)
{
	int client = GetClientOfUserId(userId);
	if (client > 0 && IsClientInGame(client))
	{
		Menu_ShowQuests(client);
	}
	return Plugin_Stop;
}
