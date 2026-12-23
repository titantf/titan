// titan-mvm: the mission menu of mvm_ maps (#683).
//
//   sm_mission [popfile], sm_missions   players: a menu by difficulty, then by mission
//
// On normal maps Attack on Teufort has its own !mission with the same menu, and
// !missions opens that one. An admin (change-map flag, override
// "titan_mvm_mission") switches at once; anyone else's pick starts a vote
// (vote.sp). The server console gets the mission list as text. Auto-upgrade
// is in !settings > General now, not here (autoupgrade.sp, #1327).

void Menu_Init()
{
	RegConsoleCmd("sm_mission", Command_Missions, "Vote for this MvM map's next mission between waves, from a menu or by file name: [popfile]");
	RegConsoleCmd("sm_missions", Command_Missions, "Open the mission menu of this MvM map");
	AddCommandListener(Menu_OnMission, "sm_mission");
}

/** Before Attack on Teufort's own sm_mission, which answers mvm_ maps with a refusal. */
Action Menu_OnMission(int client, const char[] command, int argc)
{
	if (Catalog_Get() == null)
	{
		return Plugin_Continue;
	}
	Command_Missions(client, argc);
	return Plugin_Stop;
}

public Action Command_Missions(int client, int args)
{
	bool missions = Catalog_Get() != null;
	if (client == 0)
	{
		Menu_PrintList();
	}
	else if (missions)
	{
		Menu_Command(client, args);
	}
	else if (FindConVar("aot_mission_vote") == null)
	{
		ReplyToCommand(client, "%sThis map has no missions.", TITAN_CHAT_TAG);
	}
	else
	{
		char name[16];
		GetCmdArg(0, name, sizeof(name));
		if (!StrEqual(name, "sm_missions", false))
		{
			// Attack on Teufort answers sm_mission itself.
			return Plugin_Continue;
		}
		FakeClientCommandEx(client, "sm_mission");
	}
	return Plugin_Handled;
}

static void Menu_Command(int client, int args)
{
	if (args < 1)
	{
		Menu_ShowTiers(client);
		return;
	}
	char mission[PLATFORM_MAX_PATH];
	GetCmdArg(1, mission, sizeof(mission));
	TrimString(mission);
	Menu_Choose(client, mission);
}

static void Menu_PrintList()
{
	ArrayList list = Catalog_Get();
	if (list == null)
	{
		PrintToServer("[titan-mvm] This map has no mission list.");
		return;
	}
	char running[PLATFORM_MAX_PATH], tier[16], length[32];
	Mvm_Popfile(running, sizeof(running));
	MissionEntry entry;
	for (int i = 0; i < list.Length; i++)
	{
		list.GetArray(i, entry);
		Catalog_TierName(entry.tier, tier, sizeof(tier));
		Catalog_Length(entry, length, sizeof(length));
		PrintToServer("[titan-mvm] %s: %s [%s, %s]%s", entry.name, entry.label, tier, length[0] != '\0' ? length : "waves not known",
			StrEqual(entry.name, running, false) ? ", running" : "");
	}
	PrintToServer("[titan-mvm] %d missions", list.Length);
}

void Menu_ShowTiers(int client)
{
	ArrayList list = Catalog_Get();
	if (list == null)
	{
		return;
	}
	int counts[TIER_COUNT];
	MissionEntry entry;
	for (int i = 0; i < list.Length; i++)
	{
		list.GetArray(i, entry);
		counts[entry.tier]++;
	}
	char map[PLATFORM_MAX_PATH], popfile[PLATFORM_MAX_PATH], running[MISSION_LABEL_LEN];
	GetCurrentMap(map, sizeof(map));
	Mvm_Popfile(popfile, sizeof(popfile));
	Catalog_Label(popfile, running, sizeof(running));

	Menu menu = new Menu(Menu_OnTier);
	Titan_MenuTitle(menu, "Missions on %s\nRunning: %s", map, running);
	char info[8], tier[16], text[64];
	for (int i = 0; i < TIER_COUNT; i++)
	{
		if (counts[i] > 0)
		{
			IntToString(i, info, sizeof(info));
			Catalog_TierName(i, tier, sizeof(tier));
			Format(text, sizeof(text), "%s (%d)", tier, counts[i]);
			menu.AddItem(info, text);
		}
	}
	if (list.Length == 0)
	{
		menu.AddItem("", "This map has no mission to switch to", ITEMDRAW_DISABLED);
	}
	if (CommandExists("sm_rtv") || CommandExists("sm_nominate"))
	{
		menu.AddItem("map", "Another map");
	}
	Menu_Send(menu, client, Menu_OnTier);
}

public int Menu_OnTier(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, "map"))
		{
			Menu_ShowMaps(client);
		}
		else if (info[0] == '@')
		{
			Menu_Choose(client, info);
		}
		else
		{
			Menu_ShowMissions(client, StringToInt(info));
		}
	}
	return 0;
}

static void Menu_ShowMissions(int client, int tier)
{
	ArrayList list = Catalog_Get();
	if (list == null)
	{
		return;
	}
	char map[PLATFORM_MAX_PATH], running[PLATFORM_MAX_PATH], name[16];
	GetCurrentMap(map, sizeof(map));
	Mvm_Popfile(running, sizeof(running));
	Catalog_TierName(tier, name, sizeof(name));

	Menu menu = new Menu(Menu_OnMissionPick);
	Titan_MenuTitle(menu, "%s missions on %s", name, map);
	menu.ExitBackButton = true;
	MissionEntry entry;
	char title[MISSION_LABEL_LEN], text[MISSION_LABEL_LEN + 32];
	for (int i = 0; i < list.Length; i++)
	{
		list.GetArray(i, entry);
		if (entry.tier != tier)
		{
			continue;
		}
		bool current = StrEqual(entry.name, running, false);
		Catalog_Title(entry, title, sizeof(title));
		strcopy(text, sizeof(text), title);
		char length[32];
		Catalog_Length(entry, length, sizeof(length));
		if (length[0] != '\0')
		{
			FormatEx(text, sizeof(text), "%s (%s)", title, length);
		}
		if (current)
		{
			StrCat(text, sizeof(text), ", running");
		}
		menu.AddItem(entry.name, text, current ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	Menu_Send(menu, client, Menu_OnMissionPick);
}

public int Menu_OnMissionPick(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Menu_ShowTiers(client);
	}
	else if (action == MenuAction_Select)
	{
		char mission[PLATFORM_MAX_PATH];
		menu.GetItem(item, mission, sizeof(mission));
		Menu_Choose(client, mission);
	}
	return 0;
}

/** Another map goes through the server's own map vote: rtv and nominations. */
static void Menu_ShowMaps(int client)
{
	Menu menu = new Menu(Menu_OnMap);
	Titan_MenuTitle(menu, "Vote for another map");
	menu.ExitBackButton = true;
	if (CommandExists("sm_nominate"))
	{
		menu.AddItem("sm_nominate", "Nominate a map for the vote");
	}
	if (CommandExists("sm_rtv"))
	{
		menu.AddItem("sm_rtv", "Ask for the map vote now");
	}
	Menu_Send(menu, client, Menu_OnMap);
}

public int Menu_OnMap(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Menu_ShowTiers(client);
	}
	else if (action == MenuAction_Select)
	{
		char command[16];
		menu.GetItem(item, command, sizeof(command));
		FakeClientCommandEx(client, "%s", command);
	}
	return 0;
}

static void Menu_Send(Menu menu, int client, MenuHandler handler)
{
#if defined TITAN_LIVETEST
	// Bots cannot see menus: the test reads and answers them instead.
	if (IsFakeClient(client))
	{
		LiveTest_OnMenu(menu, client, handler);
		return;
	}
#else
	#pragma unused handler
#endif
	menu.Display(client, MENU_TIME_FOREVER);
}

static bool Menu_IsAdmin(int client)
{
#if defined TITAN_LIVETEST
	// SourceMod gives bots no command access, so the test names its admin bot.
	if (LiveTest_IsAdmin(client))
	{
		return true;
	}
#endif
	return CheckCommandAccess(client, "titan_mvm_mission", ADMFLAG_CHANGEMAP);
}

/** A player picked a mission: an admin switches to it, anyone else asks for a vote. */
static void Menu_Choose(int client, const char[] mission)
{
	char running[PLATFORM_MAX_PATH];
	Mvm_Popfile(running, sizeof(running));
	MissionEntry entry;
	if (!Catalog_Find(mission, entry))
	{
		Titan_PrintToChat(client, "%s is not a mission of this map. Type /mission for the list.", mission);
	}
	else if (StrEqual(entry.name, running, false))
	{
		Titan_PrintToChat(client, "%s is already running.", entry.label);
	}
	else if (Menu_IsAdmin(client))
	{
		LogAction(client, -1, "\"%L\" switched the mission to %s", client, entry.name);
		Vote_Switch(client, entry);
	}
	else
	{
		Vote_Start(client, entry);
	}
}
