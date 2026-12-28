// The Daily contracts page of the one contracts menu (#1269, names from #62;
// legacy titan/quest/{command,action,replace}.sp): !quest, !quests, !q and
// !mycontracts open it, and the !contracts hub (titan-contracts) links here.
// One short line per contract (TITAN_MENU_WIDTH); the wrapped description,
// progress and reward are on the contract's own page with track, replace and
// report. Side contracts (solo, daily-capped extras) sit on this page too:
// their list lives in titan-contracts ("sm_contracts side"). Text after the
// command searches the contracts (search.sp).

void Menu_Init()
{
	RegConsoleCmd("sm_mycontracts", Command_MyContracts, "Open your daily contracts, or find one: sm_quests [name]");
	RegConsoleCmd("sm_q", Command_MyContracts, "Open your daily contracts, or find one: sm_quests [name]");
	RegConsoleCmd("sm_quest", Command_MyContracts, "Open your daily contracts, or find one: sm_quests [name]");
	RegConsoleCmd("sm_quests", Command_MyContracts, "Open your daily contracts, or find one: sm_quests [name]");
}

#define MENU_PATH "Contracts -> Daily contracts"

/** First row of the page of the list the player was on (#1915). */
static int s_iFirst[MAXPLAYERS + 1];

/** Contract (PlayerQuest id) of the page on screen. Not its slot: the slots move up when one is done (#3199). */
static char s_sOpen[MAXPLAYERS + 1][QUEST_ID_LEN];

/** The slot the contract of the page has now, -1 when it is gone: then the player reads so. */
static int Menu_OpenSlot(int client)
{
	for (int slot = 0; slot < QUESTS_MAX; slot++)
	{
		int index = Quest_Index(client, slot);
		if (g_Quest[index].used && StrEqual(g_Quest[index].id, s_sOpen[client]))
		{
			return slot;
		}
	}
	Titan_PrintToChat(client, "This contract is not active any more.");
	return -1;
}

/** The next list opens on page 1 again: a command, or another player. */
void Menu_ResetPage(int client)
{
	s_iFirst[client] = 0;
}

/** `first` as a row this menu has: the list can be shorter than when the page was left. */
int Menu_FirstRow(Menu menu, int first)
{
	int last = menu.ItemCount - 1;
	if (last < 0 || first < 0)
	{
		return 0;
	}
	return first <= last ? first : last / TITAN_MENU_PAGE_ITEMS * TITAN_MENU_PAGE_ITEMS;
}

/** From the quest slots in memory (the `quests` snapshot section): no request (#41). */
public Action Command_MyContracts(int client, int args)
{
	if (QL_IsHuman(client))
	{
		float started = GetEngineTime();
		char typed[TITAN_SEARCH_LEN];
		GetCmdArgString(typed, sizeof(typed));
		StripQuotes(typed);
		TrimString(typed);
		bool back = StrEqual(typed, "#back"); // Back from the side contracts (titan-contracts): the page they left
		if (!back)
		{
			Menu_ResetPage(client);
		}
		if (typed[0] != '\0' && !back)
		{
			Search_Open(client, typed);
		}
		else
		{
			Menu_ShowQuests(client);
		}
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

/** "1,000 XP + 50 Pass XP + 25 Gems": all that it pays, as on titan.tf. */
static void Menu_Reward(int index, char[] out, int maxlen)
{
	char xp[16], gems[16];
	QL_Number(g_Quest[index].rewardXp, xp, sizeof(xp));
	QL_Number(g_Quest[index].rewardGems, gems, sizeof(gems));
	FormatEx(out, maxlen, "%s XP", xp);
	if (g_Quest[index].rewardBattlepassXp > 0)
	{
		Format(out, maxlen, "%s + %d Pass XP", out, g_Quest[index].rewardBattlepassXp);
	}
	if (g_Quest[index].rewardGems > 0)
	{
		Format(out, maxlen, "%s + %s Gems", out, gems);
	}
}

/** Time left as " · 45m", " · 12h" or " · 3d"; "" without a time limit (#349). */
static void Menu_ShortLeft(int index, char[] out, int maxlen)
{
	out[0] = '\0';
	if (g_Quest[index].expiresAt <= 0)
	{
		return;
	}
	int minutes = (g_Quest[index].expiresAt - Quest_Now()) / 60;
	if (minutes >= 2880)
	{
		FormatEx(out, maxlen, " · %dd", minutes / 1440);
	}
	else if (minutes >= 60)
	{
		FormatEx(out, maxlen, " · %dh", minutes / 60);
	}
	else
	{
		FormatEx(out, maxlen, " · %dm", minutes < 1 ? 1 : minutes);
	}
}

/** "★ Kill 10 robots 3/10 · 5h · Rare": one list line of TITAN_MENU_WIDTH. */
void Menu_QuestLine(int index, char[] out, int maxlen)
{
	char progress[16], goal[16], left[16], count[72], name[QUEST_DESC_LEN];
	QL_Number(g_Quest[index].progress, progress, sizeof(progress));
	QL_Number(g_Quest[index].goal, goal, sizeof(goal));
	Menu_ShortLeft(index, left, sizeof(left));
	FormatEx(count, sizeof(count), "%s/%s%s%s%s", progress, goal, left, g_Quest[index].rarity[0] != '\0' ? " · " : "", g_Quest[index].rarity);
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

bool Menu_Ready(int client)
{
	return g_bLoaded[client];
}

/** Back from a contract: the hits of a search it was opened from, else the list. */
void Menu_BackToList(int client)
{
	if (!Search_Back(client))
	{
		Menu_ShowQuests(client);
	}
}

/** The list; right after joining the loading panel first, until the contracts are here (#1703). */
void Menu_ShowQuests(int client)
{
	Search_Reset(client);
	Titan_LoadingUntil(client, Menu_Ready, Menu_DrawQuests, 0, "Loading daily contracts");
}

static void Menu_DrawQuests(int client, any data)
{
	char track[64], slots[32], done[16], subtitle[128];
	Menu_MilestoneTrack(client, track, sizeof(track));
	Menu_Slots(client, slots, sizeof(slots));
	QL_Number(g_iCompleted[client], done, sizeof(done));
	FormatEx(subtitle, sizeof(subtitle), "%s\n%s · %s done", track, slots, done);

	Menu menu = new Menu(Menu_QuestsHandler, MenuAction_Select | MenuAction_Cancel | MenuAction_End);
	TitanMenu_SetTitle(menu, MENU_PATH, subtitle);

	char text[128];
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
			menu.AddItem(g_Quest[index].id, text); // not its slot: they move up while the list is open (#4291)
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
	if (Group_Count() > 0)
	{
		menu.AddItem("group", "Group contracts");
	}
	menu.AddItem("web", "Open on titan.tf");

	menu.ExitBackButton = CommandExists("sm_contracts") || CommandExists("sm_today");
	menu.DisplayAt(client, Menu_FirstRow(menu, s_iFirst[client]), MENU_TIME_FOREVER);
}

public int Menu_QuestsHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		s_iFirst[client] = menu.Selection;
		char info[QUEST_ID_LEN];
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
		else if (StrEqual(info, "group"))
		{
			GroupMenu_Show(client);
		}
		else if (info[0] != '\0')
		{
			Menu_OpenQuest(client, info);
		}
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Menu_Back(client);
	}
	return 0;
}

/** The page of the contract a row of a list stands for; the list again when it is gone. */
void Menu_OpenQuest(int client, const char[] id)
{
	strcopy(s_sOpen[client], sizeof(s_sOpen[]), id);
	int slot = Menu_OpenSlot(client);
	if (slot == -1)
	{
		Menu_BackToList(client);
		return;
	}
	Menu_ShowActions(client, slot);
}

/** One contract's page: the whole description, progress, reward, time left and actions. */
void Menu_ShowActions(int client, int slot)
{
	int index = Quest_Index(client, slot);
	if (slot < 0 || slot >= QUESTS_MAX || !g_Quest[index].used)
	{
		Menu_BackToList(client);
		return;
	}
	strcopy(s_sOpen[client], sizeof(s_sOpen[]), g_Quest[index].id);
	char about[384], reward[64], progress[16], goal[16], tag[24], extra[160];
	Titan_WrapText(g_Quest[index].description, about, sizeof(about), TITAN_MENU_WIDTH);
	QL_Number(g_Quest[index].progress, progress, sizeof(progress));
	QL_Number(g_Quest[index].goal, goal, sizeof(goal));
	Menu_Reward(index, reward, sizeof(reward));
	if (g_Quest[index].hard)
	{
		strcopy(tag, sizeof(tag), " (Hard)");
	}
	else if (g_Quest[index].rarity[0] != '\0')
	{
		FormatEx(tag, sizeof(tag), " (%s)", g_Quest[index].rarity);
	}
	FormatEx(extra, sizeof(extra), "\nProgress: %s/%s%s\nReward: %s", progress, goal, tag, reward);
	StrCat(about, sizeof(about), extra);
	if (g_Quest[index].expiresAt > 0)
	{
		char time[32];
		QL_Remaining(g_Quest[index].expiresAt - Quest_Now(), time, sizeof(time));
		FormatEx(extra, sizeof(extra), "\nTime left: %s", time);
		StrCat(about, sizeof(about), extra);
	}

	Menu menu = new Menu(Menu_ActionsHandler, MenuAction_Select | MenuAction_Cancel | MenuAction_End);
	TitanMenu_SetTitle(menu, MENU_PATH, about);
	menu.AddItem("p", g_Quest[index].pinned ? "Untrack (hide from side panel)" : "Track (show on side panel)");
	if (Actions_CanReplace(client))
	{
		menu.AddItem("r", "Replace contract");
	}
	else
	{
		char left[32], text[64];
		QL_Remaining(g_iReplaceAvailableAt[client] - Quest_Now(), left, sizeof(left));
		FormatEx(text, sizeof(text), "Replace in %s", left);
		menu.AddItem("r", text, ITEMDRAW_DISABLED);
	}
	menu.AddItem("x", "Report a problem");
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
		int slot = Menu_OpenSlot(client);
		if (slot == -1)
		{
			Menu_BackToList(client);
			return 0;
		}
		switch (info[0])
		{
			case 'p':
			{
				Actions_Pin(client, slot);
				Menu_ShowActions(client, slot);
			}
			case 'r': Menu_ShowReplaceConfirm(client);
			case 'x': Report_Begin(client, slot);
			default: Menu_BackToList(client);
		}
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Menu_BackToList(client);
	}
	return 0;
}

static void Menu_ShowReplaceConfirm(int client)
{
	if (!Actions_CanReplace(client))
	{
		Actions_PrintCooldown(client);
		Menu_BackToList(client);
		return;
	}
	// The choice of mode is the yes: one question, not two (#2029).
	Menu menu = new Menu(Menu_ReplaceConfirmHandler, MenuAction_Select | MenuAction_End);
	TitanMenu_SetTitle(menu, MENU_PATH, "Replace this contract?\nOne replace every 6 hours.");
	menu.AddItem("s", "Yes, same game mode");
	menu.AddItem("d", "Yes, any other game mode");
	menu.AddItem("n", "No, keep it");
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
		int slot = Menu_OpenSlot(client);
		if (slot == -1)
		{
			Menu_BackToList(client);
		}
		else if (info[0] == 'n')
		{
			Menu_ShowActions(client, slot);
		}
		else
		{
			Actions_Replace(client, slot, info[0] == 's');
		}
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
