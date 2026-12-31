// titan-missions: the menu of sm_forcecontract (#1639), also under Test in the admin menu
// (titan-admin). It lists only what can start on this map now: every kind, for RED, BLU or
// both, the goal contracts of this map's pool, and the stop of the running one. Each pick
// runs sm_forcecontract, so rights, checks and answers are the command's.

void SideQuestMenu_Open(int client)
{
	if (client <= 0)
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "The menu works in the game only.");
		return;
	}
	bool goalRuns = Mission_IsActive() || g_bStarting;
	Menu menu = new Menu(SideQuestMenu_OnMain);
	menu.SetTitle("Team Contracts\nA test: no reward, the run is invalid");
	if (SideQuest_IsActive() || (goalRuns && Run_MayCommand(client)))
	{
		menu.AddItem("stop", "Stop the running one");
	}
	if (!SideQuest_IsActive() && g_hPool.Length > 0 && Run_MayCommand(client))
	{
		menu.AddItem("goal", goalRuns ? "Switch the goal contract" : "Goal contract");
	}
	if (!Contract_IsRunning())
	{
		menu.AddItem("random", "Random");
		bool feasible[SQ_KIND_COUNT];
		SideQuestMenu_Feasible(feasible);
		char title[48];
		for (int kind = 0; kind < SQ_KIND_COUNT; kind++)
		{
			if (feasible[kind])
			{
				SideQuestHud_Title(kind, title, sizeof(title));
				menu.AddItem(g_sSqKindIds[kind], title);
			}
		}
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "A goal contract is running", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

/** The kinds that can start now for a team that plays here. Only while no contract runs. */
static void SideQuestMenu_Feasible(bool feasible[SQ_KIND_COUNT])
{
	int before = g_iSqTeam;
	int single = QL_SingleTeam();
	for (int team = view_as<int>(TFTeam_Red); team <= view_as<int>(TFTeam_Blue); team++)
	{
		if (single == -1 || single == team)
		{
			g_iSqTeam = team;
			SideQuestKinds_Feasible(feasible); // only ever sets
		}
	}
	g_iSqTeam = before;
}

public int SideQuestMenu_OnMain(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		FakeClientCommand(client, "sm_admin");
	}
	else if (action == MenuAction_Select)
	{
		char pick[32], name[64];
		int style;
		menu.GetItem(item, pick, sizeof(pick), style, name, sizeof(name));
		if (StrEqual(pick, "goal"))
		{
			SideQuestMenu_Goal(client);
		}
		else if (QL_SingleTeam() == -1 && !StrEqual(pick, "stop"))
		{
			SideQuestMenu_Team(client, pick, name);
		}
		else
		{
			SideQuestMenu_Run(client, pick);
		}
	}
	return 0;
}

static void SideQuestMenu_Team(int client, const char[] kind, const char[] name)
{
	Menu menu = new Menu(SideQuestMenu_OnPick);
	menu.SetTitle("Team Contract: %s", name);
	char info[48];
	menu.AddItem(kind, "Both teams, when it can be a race");
	FormatEx(info, sizeof(info), "%s red", kind);
	menu.AddItem(info, "RED only");
	FormatEx(info, sizeof(info), "%s blue", kind);
	menu.AddItem(info, "BLU only");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

/** A random goal contract, or one of this map's pool; picking one replaces a running one. */
static void SideQuestMenu_Goal(int client)
{
	Menu menu = new Menu(SideQuestMenu_OnPick);
	menu.SetTitle("Goal contract");
	if (!Contract_IsRunning())
	{
		menu.AddItem(CONTRACT_GOAL, "Random");
	}
	char info[MISSION_KEY_LEN + 8];
	MissionDef def;
	for (int i = 0; i < g_hPool.Length; i++)
	{
		g_hPool.GetArray(i, def);
		if (Run_FitsMap(def.code))
		{
			FormatEx(info, sizeof(info), "%s %s", CONTRACT_GOAL, def.key);
			menu.AddItem(info, def.name);
		}
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "None fits this map", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int SideQuestMenu_OnPick(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		SideQuestMenu_Open(client);
	}
	else if (action == MenuAction_Select)
	{
		char pick[MISSION_KEY_LEN + 8];
		menu.GetItem(item, pick, sizeof(pick));
		SideQuestMenu_Run(client, pick);
	}
	return 0;
}

static void SideQuestMenu_Run(int client, const char[] pick)
{
	LogAction(client, -1, "\"%L\" picked \"%s\" in the team contract menu", client, pick);
	ReplySource before = SetCmdReplySource(SM_REPLY_TO_CHAT); // else the answer is in the console
	FakeClientCommand(client, "sm_forcecontract %s", pick);
	SetCmdReplySource(before);
	SideQuestMenu_Open(client);
}
