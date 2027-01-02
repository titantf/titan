// titan-mvm: the screens of the records menu (#1913): the wait, the lists of missions, a mission with
// its team sizes and difficulties. They are drawn from what records.sp keeps for the player; the waves
// are in records-waves.sp, the runs in records-run.sp. A list opens on the page it was left on.
//
// Back: run -> best runs -> mission -> the list it was picked in -> the mission the list was opened
// from -> !mission, when the menu was opened there. The first screen has no Back.

/** The start of a title. */
#define RECORDS_PATH "Records -> "

// --- where Back goes ---------------------------------------------------------

/** There is a screen before the one a question is for. */
static bool Records_HasBack(int client, int wait)
{
	if (wait == RecordsWait_Run || g_Records[client].fromMenu)
	{
		return true;
	}
	if (wait == RecordsWait_Mission)
	{
		return g_Records[client].fromList;
	}
	return Records_FromMapList(client) || g_Records[client].home[0] != '\0';
}

static bool Records_FromMapList(int client)
{
	return g_Records[client].listKind == RecordsList_All && g_Records[client].viaMap;
}

static void Records_Back(int client, int wait)
{
	if (wait == RecordsWait_Run)
	{
		Records_LeaveRun(client);
	}
	else if (wait == RecordsWait_Mission && g_Records[client].fromList)
	{
		g_Records[client].fromList = false;
		if (g_Records[client].list != null)
		{
			Records_ShowList(client);
		}
		else
		{
			Records_LoadList(client, g_Records[client].listKind);
		}
	}
	else if (wait == RecordsWait_List && Records_FromMapList(client))
	{
		g_Records[client].viaMap = false;
		Records_LoadList(client, RecordsList_Map);
	}
	else if (wait == RecordsWait_List && g_Records[client].home[0] != '\0')
	{
		Records_LoadMission(client, g_Records[client].home, g_Records[client].homeGroup, g_Records[client].homeTeam);
		g_Records[client].home[0] = '\0';
	}
	else if (g_Records[client].fromMenu)
	{
		Menu_ShowTiers(client);
	}
}

void Records_Display(Menu menu, int client, int first = 0)
{
	Titan_FitMenu(menu, "records menu");
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

// --- the wait ----------------------------------------------------------------

void Records_ShowLoading(int client)
{
	char number[12];
	IntToString(g_Records[client].ask, number, sizeof(number));
	Menu menu = new Menu(Menu_RecordsLoading);
	Titan_MenuTitle(menu, "MvM records");
	menu.ExitBackButton = Records_HasBack(client, g_Records[client].wait);
	menu.AddItem(number, "Loading from the website..", ITEMDRAW_DISABLED);
	Records_Display(menu, client);
}

public int Menu_RecordsLoading(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel)
	{
		// The answer itself replaces this menu: then the player waits for nothing any more.
		char number[12];
		menu.GetItem(0, number, sizeof(number));
		if (g_Records[client].ask != StringToInt(number))
		{
			return 0;
		}
		g_Records[client].ask = 0;
		if (item == MenuCancel_ExitBack)
		{
			Records_Back(client, g_Records[client].wait);
		}
	}
	return 0;
}

void Records_ShowProblem(int client, const char[] text)
{
	Menu menu = new Menu(Menu_RecordsProblem);
	Titan_MenuTitle(menu, "MvM records\n%s", text);
	menu.ExitBackButton = Records_HasBack(client, g_Records[client].wait);
	menu.AddItem("again", "Try again");
	Records_Display(menu, client);
}

public int Menu_RecordsProblem(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Records_Back(client, g_Records[client].wait);
	}
	else if (action == MenuAction_Select)
	{
		Records_Again(client);
	}
	return 0;
}

// --- the lists of missions ---------------------------------------------------

void Records_ShowList(int client)
{
	ArrayList list = g_Records[client].list;
	int kind = g_Records[client].listKind;
	char text[RECORDS_ROW], info[12];
	Menu menu = new Menu(Menu_RecordsList);
	menu.ExitBackButton = Records_HasBack(client, RecordsWait_List);
	if (kind == RecordsList_Map)
	{
		char map[PLATFORM_MAX_PATH];
		GetCurrentMap(map, sizeof(map));
		char plain[RECORDS_ROW];
		Records_MapName(map, plain, sizeof(plain));
		Records_Short(plain, RECORDS_PATH, text, sizeof(text));
		Titan_MenuTitle(menu, RECORDS_PATH ... FIT_NAME, text);
		menu.AddItem("all", "Missions of every map");
	}
	else if (kind == RecordsList_Search)
	{
		Records_Short(g_Records[client].typed, RECORDS_PATH, text, sizeof(text));
		Titan_MenuTitle(menu, RECORDS_PATH ... FIT_NAME, text);
	}
	else
	{
		Titan_MenuTitle(menu, RECORDS_PATH ... "Every map\nMost played first");
	}
	// Maps share mission names: a name that is there twice gets its map.
	RecordsEntry entry;
	StringMap names = new StringMap();
	for (int i = 0; i < list.Length; i++)
	{
		list.GetArray(i, entry);
		if (!names.SetValue(entry.name, 0, false))
		{
			names.SetValue(entry.name, 1);
		}
	}
	for (int i = 0; i < list.Length; i++)
	{
		list.GetArray(i, entry);
		int twice = 0;
		names.GetValue(entry.name, twice);
		Records_MissionRow(entry.name, twice != 0 ? entry.map : "", entry.stars, text, sizeof(text));
		IntToString(i, info, sizeof(info));
		menu.AddItem(info, text);
	}
	delete names;
	if (list.Length == 0)
	{
		menu.AddItem("", "No mission has records yet", ITEMDRAW_DISABLED);
	}
	Records_Display(menu, client, g_Records[client].firstList[kind]);
}

public int Menu_RecordsList(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Records_Back(client, RecordsWait_List);
	}
	else if (action == MenuAction_Select)
	{
		char info[12];
		menu.GetItem(item, info, sizeof(info));
		g_Records[client].firstList[g_Records[client].listKind] = menu.Selection;
		if (StrEqual(info, "all"))
		{
			g_Records[client].viaMap = true;
			Records_LoadList(client, RecordsList_All);
			return 0;
		}
		// A second !records may have emptied the list under this menu.
		int row = StringToInt(info);
		if (g_Records[client].list != null && row < g_Records[client].list.Length)
		{
			RecordsEntry entry;
			g_Records[client].list.GetArray(row, entry);
			g_Records[client].fromList = true;
			g_Records[client].wish = 0;
			Records_LoadMission(client, entry.id, -1, -1);
		}
	}
	return 0;
}

// --- a mission ---------------------------------------------------------------

/** "x1000, 2 players": what the records on the screen are of. */
void Records_ChoiceText(int client, int team, char[] out, int maxlen)
{
	char group[24], size[24];
	Records_GroupName(g_Records[client].group, group, sizeof(group));
	Records_TeamName(team, size, sizeof(size));
	FormatEx(out, maxlen, "%s, %s", group, size);
}

/** The team size a press on its row shows; -1 when there are more to choose from (#2029). */
static int Records_OtherTeam(int client)
{
	if (g_Records[client].teams.Length != 1)
	{
		return -1;
	}
	return g_Records[client].team == 0 ? g_Records[client].teams.Get(0) : 0;
}

/** The same for the difficulty. */
static int Records_OtherGroup(int client)
{
	int rest = g_Records[client].groups & ~(1 << g_Records[client].group);
	for (int group = 0; group < RECORDS_GROUPS; group++)
	{
		if (rest == (1 << group))
		{
			return group;
		}
	}
	return -1;
}

void Records_ShowMission(int client)
{
	if (g_Records[client].runs == null)
	{
		return; // the player left, or asked for something else
	}
	char choice[48], stars[96], text[RECORDS_ROW], piece[32];
	Records_ChoiceText(client, g_Records[client].team, choice, sizeof(choice));
	if (g_Records[client].hasTimes)
	{
		int times[RATING_TIMES];
		char rest[48];
		g_Records[client].limits.GetArray(0, times);
		Records_StarTimes(times, 0, stars, sizeof(stars));
		Records_StarTimes(times, 2, rest, sizeof(rest));
		Format(stars, sizeof(stars), "%s\n%s%s", stars, rest, g_Records[client].estimated ? " (estimated)" : "");
	}
	else
	{
		strcopy(stars, sizeof(stars), g_Records[client].sizes && g_Records[client].team == 0
			? "Pick a team size for star times" : "No star times here yet");
	}
	Menu menu = new Menu(Menu_RecordsMission);
	Records_Short(g_Records[client].name, RECORDS_PATH, text, sizeof(text));
	Titan_MenuTitle(menu, RECORDS_PATH ... FIT_NAME ... "\n%s\n%s", text, choice, stars);
	menu.ExitBackButton = Records_HasBack(client, RecordsWait_Mission);
	int runs = g_Records[client].runs.Length;
	if (!g_Records[client].board)
	{
		menu.AddItem("", "Best runs are not available yet", ITEMDRAW_DISABLED);
	}
	else if (runs == 0)
	{
		menu.AddItem("", "No ranked run here yet", ITEMDRAW_DISABLED);
	}
	else
	{
		FormatEx(text, sizeof(text), "Best runs (%d)", runs);
		menu.AddItem("runs", text);
	}
	if (g_Records[client].ownId[0] != '\0')
	{
		char time[RECORDS_TIME];
		Records_TimeText(g_Records[client].ownTime, g_Records[client].ownStars, time, sizeof(time));
		FormatEx(text, sizeof(text), "Your best: %s", time);
		menu.AddItem("own", text);
	}
	else if (runs > 0)
	{
		menu.AddItem("", "You have no ranked run here yet", ITEMDRAW_DISABLED);
	}
	if (Records_LastWave(client) > 0)
	{
		menu.AddItem("waves", "Every wave");
	}
	if (g_Records[client].teams.Length > 0)
	{
		int other = Records_OtherTeam(client);
		Records_TeamName(other == -1 ? g_Records[client].team : other, piece, sizeof(piece));
		FormatEx(text, sizeof(text), "%s: %s", other == -1 ? "Team" : "Show instead", piece);
		menu.AddItem("teams", text);
	}
	int groups = g_Records[client].groups;
	if ((groups & (groups - 1)) != 0) // more than one
	{
		int other = Records_OtherGroup(client);
		Records_GroupName(other == -1 ? g_Records[client].group : other, piece, sizeof(piece));
		FormatEx(text, sizeof(text), "%s: %s", other == -1 ? "Difficulty" : "Show instead", piece);
		menu.AddItem("groups", text);
	}
	if (!g_Records[client].fromList)
	{
		menu.AddItem("list", "Other missions");
	}
	Records_Display(menu, client);
}

public int Menu_RecordsMission(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Records_Back(client, RecordsWait_Mission);
	}
	else if (action == MenuAction_Select && g_Records[client].runs != null)
	{
		char info[12];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, "runs"))
		{
			Records_ShowRuns(client);
		}
		else if (StrEqual(info, "own"))
		{
			g_Records[client].fromRuns = false;
			Records_LoadRun(client, g_Records[client].ownId);
		}
		else if (StrEqual(info, "waves"))
		{
			Records_ShowWaves(client);
		}
		else if (StrEqual(info, "teams"))
		{
			int team = Records_OtherTeam(client);
			if (team == -1)
			{
				Records_ShowTeams(client);
				return 0;
			}
			Records_LoadMission(client, g_Records[client].mission, g_Records[client].group, team);
		}
		else if (StrEqual(info, "groups"))
		{
			int group = Records_OtherGroup(client);
			if (group == -1)
			{
				Records_ShowGroups(client);
				return 0;
			}
			Records_LoadMission(client, g_Records[client].mission, group, g_Records[client].team);
		}
		else if (StrEqual(info, "list"))
		{
			strcopy(g_Records[client].home, RECORDS_ID, g_Records[client].mission);
			g_Records[client].homeGroup = g_Records[client].group;
			g_Records[client].homeTeam = g_Records[client].team;
			g_Records[client].viaMap = false;
			Records_LoadList(client, Records_FirstList());
		}
	}
	return 0;
}

/** A row of a choice; the one on the screen now cannot be picked. */
static void Records_AddChoice(Menu menu, int value, const char[] name, bool shown)
{
	char info[12], text[48];
	IntToString(value, info, sizeof(info));
	FormatEx(text, sizeof(text), "%s%s", name, shown ? " (shown)" : "");
	menu.AddItem(info, text, shown ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
}

static void Records_ShowTeams(int client)
{
	char name[RECORDS_ROW];
	Menu menu = new Menu(Menu_RecordsTeams);
	Records_Short(g_Records[client].name, " -> Team size", name, sizeof(name));
	Titan_MenuTitle(menu, FIT_NAME ... " -> Team size", name);
	menu.ExitBackButton = true;
	for (int i = -1; i < g_Records[client].teams.Length; i++)
	{
		int team = i < 0 ? 0 : g_Records[client].teams.Get(i);
		Records_TeamName(team, name, sizeof(name));
		Records_AddChoice(menu, team, name, team == g_Records[client].team);
	}
	Records_Display(menu, client);
}

public int Menu_RecordsTeams(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		char info[12];
		menu.GetItem(item, info, sizeof(info));
		Records_LoadMission(client, g_Records[client].mission, g_Records[client].group, StringToInt(info));
		return 0;
	}
	return Records_OnSubMenu(menu, action, client, item);
}

static void Records_ShowGroups(int client)
{
	char name[RECORDS_ROW];
	Menu menu = new Menu(Menu_RecordsGroups);
	Records_Short(g_Records[client].name, " -> Difficulty", name, sizeof(name));
	Titan_MenuTitle(menu, FIT_NAME ... " -> Difficulty", name);
	menu.ExitBackButton = true;
	for (int group = 0; group < RECORDS_GROUPS; group++)
	{
		if ((g_Records[client].groups & (1 << group)) != 0)
		{
			Records_GroupName(group, name, sizeof(name));
			Records_AddChoice(menu, group, name, group == g_Records[client].group);
		}
	}
	Records_Display(menu, client);
}

public int Menu_RecordsGroups(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		char info[12];
		menu.GetItem(item, info, sizeof(info));
		Records_LoadMission(client, g_Records[client].mission, StringToInt(info), g_Records[client].team);
		return 0;
	}
	return Records_OnSubMenu(menu, action, client, item);
}

/** The end of a menu and its Back, for the menus right under a mission. */
int Records_OnSubMenu(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Records_ShowMission(client);
	}
	return 0;
}
