// titan-mvm: the runs of the records menu (#1913): the best runs of a mission, one run with its
// players and waves, and its page on the website.

#include <titan/site>

#define RECORDS_RUN_PAGE "/missions/run/"

void Records_ShowRuns(int client)
{
	if (g_Records[client].runs == null)
	{
		return; // the player left, or asked for something else
	}
	char text[RECORDS_ROW], choice[48];
	RecordsRow run;
	Records_ChoiceText(client, g_Records[client].team, choice, sizeof(choice));
	Menu menu = new Menu(Menu_RecordsRuns);
	Records_Short(g_Records[client].name, " -> Best runs", text, sizeof(text));
	Titan_MenuTitle(menu, FIT_NAME ... " -> Best runs\n%s", text, choice);
	menu.ExitBackButton = true;
	for (int i = 0; i < g_Records[client].runs.Length; i++)
	{
		g_Records[client].runs.GetArray(i, run);
		Records_RunRow(run.time, run.stars, run.who, text, sizeof(text));
		menu.AddItem(run.id, text);
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No ranked run here yet", ITEMDRAW_DISABLED); // a menu without items is not shown
	}
	Records_Display(menu, client, g_Records[client].firstRuns);
}

public int Menu_RecordsRuns(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		char id[RECORDS_RUN_ID];
		menu.GetItem(item, id, sizeof(id));
		g_Records[client].firstRuns = menu.Selection;
		g_Records[client].fromRuns = true;
		Records_LoadRun(client, id);
		return 0;
	}
	return Records_OnSubMenu(menu, action, client, item);
}

/** Back from a run: to the best runs, or to the mission it is the player's best of. */
void Records_LeaveRun(int client)
{
	if (g_Records[client].fromRuns)
	{
		Records_ShowRuns(client);
	}
	else
	{
		Records_ShowMission(client);
	}
}

// --- one run -----------------------------------------------------------------

void Records_ClearRun(int client)
{
	delete g_Records[client].runWaves;
	delete g_Records[client].players;
	g_Records[client].firstRun = 0;
}

void Records_LoadRun(int client, const char[] id)
{
	char run[RECORDS_RUN_ID], path[64];
	strcopy(run, sizeof(run), id);
	if (run[0] == '\0')
	{
		return; // a menu from before a second !records
	}
	Records_ClearRun(client);
	strcopy(g_Records[client].runId, RECORDS_RUN_ID, run);
	FormatEx(path, sizeof(path), "/mvm/records/runs/%s", run);
	Records_Fetch(path, null, Records_OnRun, Records_Ask(client, RecordsWait_Run));
}

public void Records_OnRun(int httpStatus, JSON body, const char[] error, any data)
{
	int client = Records_Asker(data);
	if (client == 0)
	{
		return;
	}
	if (httpStatus != 200 || body == null)
	{
		Records_Fail(client, httpStatus);
		return;
	}
	g_Records[client].ask = 0;
	JSONObject root = view_as<JSONObject>(body);
	RecordsRow run;
	Records_ReadRow(root, run);
	g_Records[client].runTime = run.time;
	g_Records[client].runStars = run.stars;
	g_Records[client].runTeam = run.team;
	g_Records[client].runAt = root.GetInt("at");
	g_Records[client].runLost = root.GetInt("lostTries");
	JSONObject mission = view_as<JSONObject>(root.Get("mission"));
	mission.GetString("name", g_Records[client].runName, RECORDS_NAME);
	delete mission;
	g_Records[client].runWaves = new ArrayList(sizeof(RecordsRow));
	Records_ReadRows(root, "waves", g_Records[client].runWaves);
	g_Records[client].players = new ArrayList(ByteCountToCells(RECORDS_ROW));
	char name[RECORDS_ROW];
	JSONArray players = view_as<JSONArray>(root.Get("players"));
	for (int i = 0; i < players.Length; i++)
	{
		players.GetString(i, name, sizeof(name));
		g_Records[client].players.PushString(name);
	}
	delete players;
	Records_ShowRun(client);
}

static void Records_ShowRun(int client)
{
	if (g_Records[client].players == null)
	{
		return;
	}
	char choice[48], time[RECORDS_TIME], date[16], lost[24], name[RECORDS_ROW], text[RECORDS_ROW];
	Records_ChoiceText(client, g_Records[client].runTeam, choice, sizeof(choice));
	Records_TimeText(g_Records[client].runTime, g_Records[client].runStars, time, sizeof(time));
	FormatTime(date, sizeof(date), "%Y-%m-%d", g_Records[client].runAt);
	if (g_Records[client].runLost > 0)
	{
		FormatEx(lost, sizeof(lost), ", lost tries: %d", g_Records[client].runLost);
	}
	Menu menu = new Menu(Menu_RecordsRun);
	Records_Short(g_Records[client].runName, "", text, sizeof(text));
	Titan_MenuTitle(menu, FIT_NAME ... "\n%s\n%s\n%s%s", text, choice, time, date, lost);
	menu.ExitBackButton = true;
	menu.AddItem("site", "Open this run on the website");
	if (g_Records[client].runWaves.Length > 0)
	{
		menu.AddItem("waves", "The times of its waves");
	}
	for (int i = 0; i < g_Records[client].players.Length; i++)
	{
		g_Records[client].players.GetString(i, name, sizeof(name));
		TitanMenu_Fit(text, sizeof(text), name);
		menu.AddItem("", text, ITEMDRAW_DISABLED);
	}
	Records_Display(menu, client, g_Records[client].firstRun);
}

public int Menu_RecordsRun(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Records_LeaveRun(client);
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		g_Records[client].firstRun = menu.Selection;
		if (StrEqual(info, "waves"))
		{
			Records_ShowRunWaves(client);
		}
		else
		{
			Records_OpenRunPage(client);
		}
	}
	return 0;
}

static void Records_ShowRunWaves(int client)
{
	if (g_Records[client].runWaves == null)
	{
		return;
	}
	char text[RECORDS_ROW], time[RECORDS_TIME];
	RecordsRow wave;
	Menu menu = new Menu(Menu_RecordsRunWaves);
	Records_TimeText(g_Records[client].runTime, g_Records[client].runStars, time, sizeof(time));
	Records_Short(g_Records[client].runName, " -> Run", text, sizeof(text));
	Titan_MenuTitle(menu, FIT_NAME ... " -> Run\n%s", text, time);
	menu.ExitBackButton = true;
	for (int i = 0; i < g_Records[client].runWaves.Length; i++)
	{
		g_Records[client].runWaves.GetArray(i, wave);
		Records_TimeText(wave.time, wave.stars, time, sizeof(time));
		FormatEx(text, sizeof(text), "Wave %d: %s", wave.wave, time);
		menu.AddItem("", text, ITEMDRAW_DISABLED);
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No wave was saved", ITEMDRAW_DISABLED); // a menu without items is not shown
	}
	Records_Display(menu, client);
}

public int Menu_RecordsRunWaves(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Records_ShowRun(client);
	}
	return 0;
}

/** The run's page on the website (titan-players' `titan_site_url`, else titan.tf). */
static void Records_OpenRunPage(int client)
{
	if (g_Records[client].runId[0] == '\0')
	{
		return;
	}
	char site[128], url[256];
	ConVar cv = FindConVar("titan_site_url");
	if (cv != null)
	{
		cv.GetString(site, sizeof(site));
	}
	if (site[0] == '\0')
	{
		strcopy(site, sizeof(site), "https://titan.tf");
	}
	int len = strlen(site);
	if (site[len - 1] == '/')
	{
		site[len - 1] = '\0';
	}
	FormatEx(url, sizeof(url), "%s%s%s", site, RECORDS_RUN_PAGE, g_Records[client].runId);
	Titan_ShowSite(client, "MvM run", url);
}
