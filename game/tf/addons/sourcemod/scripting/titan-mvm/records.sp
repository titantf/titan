// titan-mvm: the records of the MvM missions in the game (#1913).
//
//   sm_records [mission], sm_missionrecords, sm_stars   players: the mission played now, or a search
//
// Everything in the menu comes from the website: GET /mvm/star-times has the time each star needs,
// GET /mvm/records/* the missions, the best runs, a player's own best and a run. Its answers stay
// for a minute, so going back and forth does not ask again; only the board, which has the player's
// own best, is asked for each time. records-menu.sp draws the lists and a
// mission, records-waves.sp its waves, records-run.sp the runs; records-read.sp reads the answers and
// records-pure.sp has the texts.
//
// Each player has one question on its way at most (RecordsState.ask): a later one makes the answer
// to the one before it worthless, and closing the "Loading" menu does the same.
//
// Log line, once per mission and map, when a mission's menu was filled:
//   records menu of <mission>: <n> team sizes, <n> waves, <n> runs

#include "records-pure.sp"

#define RECORDS_KEEP 60        // seconds an answer is used again
#define RECORDS_LOADING 0.4    // seconds without an answer until the player is told
#define RECORDS_ID 128         // a mission's popfile name
#define RECORDS_NAME 96
#define RECORDS_RUN_ID 32
#define RECORDS_TYPED 64
#define RECORDS_LIST 100       // rows of a list

/** What a player waits for. */
enum
{
	RecordsWait_List = 0,
	RecordsWait_Mission,
	RecordsWait_Run
}

/** The lists of missions. */
enum
{
	RecordsList_Map = 0,
	RecordsList_All,
	RecordsList_Search,
	RecordsList_Count
}

/** A mission in a list. */
enum struct RecordsEntry
{
	char id[RECORDS_ID];
	char map[RECORDS_ID];
	char name[RECORDS_NAME];
	int stars;
}

/** A run, or a wave of a run or of the best ones. */
enum struct RecordsRow
{
	char id[RECORDS_RUN_ID];
	char who[RECORDS_ROW];
	int wave;
	int time;  // as times-pure.sp has it
	int stars;
	int team;
}

/** What a player looks at. */
enum struct RecordsState
{
	int ask;           // number of the question on its way, 0 for none
	int wait;          // RecordsWait_* of the last question
	bool fromMenu;     // opened from !mission: Back ends there

	int listKind;
	char typed[RECORDS_TYPED];
	ArrayList list;    // RecordsEntry
	bool viaMap;       // the list of all missions was opened from the map's
	int firstList[RecordsList_Count];
	char home[RECORDS_ID]; // the mission the list was opened from
	int homeGroup;
	int homeTeam;

	char mission[RECORDS_ID];
	char name[RECORDS_NAME];
	bool fromList;     // it was picked in the list
	int group;         // -1 until the website says which difficulty opens
	int groups;        // a bit for each difficulty with records
	int team;          // 0 every size, -1 until one is picked
	int wish;          // the size to pick when it has star times
	ArrayList teams;
	bool sizes;        // some team size has star times
	bool hasTimes;     // this one does
	bool estimated;    // they are not from recorded clears alone yet
	ArrayList limits;  // the slowest seconds for 5, 4, 3 and 2 stars: row 0 the mission, then each wave
	bool board;        // the website has the lines below
	char ownId[RECORDS_RUN_ID]; // the player's best run, empty for none
	int ownTime;
	int ownStars;
	ArrayList runs;    // RecordsRow
	ArrayList waves;   // RecordsRow
	int firstRuns;
	int firstWaves;

	char runId[RECORDS_RUN_ID];
	bool fromRuns;     // it was picked in the best runs
	char runName[RECORDS_NAME]; // its mission
	int runTime;
	int runStars;
	int runTeam;
	int runAt;         // Unix time of the finish
	int runLost;
	ArrayList runWaves; // RecordsRow
	ArrayList players;  // names
	int firstRun;
}

RecordsState g_Records[MAXPLAYERS + 1];

static int s_iRecordsAsk;           // number of the last question of anyone
static StringMap s_hRecordsLogged;  // missions with a log line on this map

void Records_Init()
{
	s_hRecordsLogged = new StringMap();
	RegConsoleCmd("sm_records", Command_Records, "Star times, best runs and your own best of the MvM missions: sm_records [mission]");
	RegConsoleCmd("sm_missionrecords", Command_Records, "Star times, best runs and your own best of the MvM missions: sm_records [mission]");
	RegConsoleCmd("sm_stars", Command_Records, "Star times, best runs and your own best of the MvM missions: sm_records [mission]");
	LogMessage("titan-mvm: menu sweep, records from !times, a refused vote keeps its menu (#2029)");
}

void Records_OnMapStart()
{
	s_hRecordsLogged.Clear();
}

void Records_OnDisconnect(int client)
{
	Records_ClearMission(client);
	Records_ClearRun(client);
	delete g_Records[client].list;
	RecordsState empty;
	g_Records[client] = empty;
}

public Action Command_Records(int client, int args)
{
	if (!Mvm_IsHuman(client))
	{
		ReplyToCommand(client, "%sThe records are a menu in the game, and a page on titan.tf/missions.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char typed[RECORDS_TYPED];
	GetCmdArgString(typed, sizeof(typed));
	StripQuotes(typed);
	TrimString(typed);
	Records_Open(client, false, typed);
	return Plugin_Handled;
}

/** The records of the mission played now, from the menu of !mission. */
void Records_OpenFromMenu(int client)
{
	Records_Open(client, true, "");
}

/** The same, from the menu of !times. */
void Records_OpenHere(int client)
{
	Records_Open(client, false, "");
}

static void Records_Open(int client, bool fromMenu, const char[] typed)
{
	if (!g_bApi)
	{
		Titan_PrintToChat(client, "The records are on the website, and this server cannot reach it now.");
		return;
	}
	Records_OnDisconnect(client);
	g_Records[client].fromMenu = fromMenu;
	if (typed[0] != '\0')
	{
		strcopy(g_Records[client].typed, RECORDS_TYPED, typed);
		Records_LoadList(client, RecordsList_Search);
		return;
	}
	char popfile[PLATFORM_MAX_PATH];
	if (Mvm_Playing())
	{
		Mvm_Popfile(popfile, sizeof(popfile));
	}
	if (popfile[0] == '\0')
	{
		Records_LoadList(client, Records_FirstList());
		return;
	}
	g_Records[client].wish = Rating_Team();
	Records_LoadMission(client, popfile, Records_Group(Scale_X1000(), UpExt_Run()), -1);
}

/** The missions of this map, or all of them on a map without any. */
int Records_FirstList()
{
	return Catalog_Get() != null ? RecordsList_Map : RecordsList_All;
}

// --- questions -------------------------------------------------------------

/** A new question of a player: what its callback gets. */
int Records_Ask(int client, int wait)
{
	s_iRecordsAsk = s_iRecordsAsk % 0x7FFFFF + 1;
	g_Records[client].ask = s_iRecordsAsk;
	g_Records[client].wait = wait;
	int data = s_iRecordsAsk << 8 | client;
	CreateTimer(RECORDS_LOADING, Timer_RecordsLoading, data, TIMER_FLAG_NO_MAPCHANGE);
	return data;
}

/** The player who still waits for this answer, or 0. */
int Records_Asker(int data)
{
	int client = data & 0xFF;
	return Mvm_IsHuman(client) && g_Records[client].ask == data >> 8 ? client : 0;
}

public Action Timer_RecordsLoading(Handle timer, any data)
{
	int client = Records_Asker(data);
	if (client > 0)
	{
		Records_ShowLoading(client);
	}
	return Plugin_Stop;
}

/** Asks the website and deletes `query`. `fresh`: seconds an answer from before is used without asking. */
void Records_Fetch(const char[] path, StringMap query, TitanHttpCallback callback, int data, int fresh = RECORDS_KEEP)
{
	if (g_bApi)
	{
		TitanAPI_Get(path, query, callback, data, RECORDS_KEEP, 0, fresh);
	}
	else
	{
		Records_Fail(data & 0xFF, 0);
	}
	delete query;
}

/** No answer to show. 404: the website is from before the records. */
void Records_Fail(int client, int status)
{
	g_Records[client].ask = 0;
	if (status != 404)
	{
		Records_ShowProblem(client, "The website does not answer.\nTry again in a minute.");
	}
	else if (g_Records[client].wait == RecordsWait_Run)
	{
		Records_ShowProblem(client, "The website has no such run.");
	}
	else
	{
		Records_ShowProblem(client, "Records are not available yet.");
	}
}

/** The last question once more. */
void Records_Again(int client)
{
	switch (g_Records[client].wait)
	{
		case RecordsWait_List:
		{
			Records_LoadList(client, g_Records[client].listKind);
		}
		case RecordsWait_Mission:
		{
			Records_LoadMission(client, g_Records[client].mission, g_Records[client].group, g_Records[client].team);
		}
		case RecordsWait_Run:
		{
			Records_LoadRun(client, g_Records[client].runId);
		}
	}
}

// --- lists -----------------------------------------------------------------

void Records_LoadList(int client, int kind)
{
	delete g_Records[client].list;
	g_Records[client].listKind = kind;
	StringMap query = new StringMap();
	if (kind == RecordsList_Map)
	{
		char map[PLATFORM_MAX_PATH];
		GetCurrentMap(map, sizeof(map));
		query.SetString("map", map);
	}
	else if (kind == RecordsList_Search)
	{
		query.SetString("q", g_Records[client].typed);
	}
	Records_Fetch("/mvm/records/missions", query, Records_OnList, Records_Ask(client, RecordsWait_List));
}

public void Records_OnList(int httpStatus, JSON body, const char[] error, any data)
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
	int kind = g_Records[client].listKind;
	delete g_Records[client].list;
	ArrayList list = Records_ReadList(view_as<JSONObject>(body), kind == RecordsList_Search ? g_Records[client].typed : "");
	g_Records[client].list = list;
	if (kind == RecordsList_Search && list.Length == 0)
	{
		Titan_PrintToChat(client, "No MvM mission has \"%s\" in its name. Pick one from the list.", g_Records[client].typed);
		Records_LoadList(client, Records_FirstList());
	}
	else if (kind == RecordsList_Search && list.Length == 1)
	{
		RecordsEntry entry;
		list.GetArray(0, entry);
		Records_LoadMission(client, entry.id, -1, -1);
	}
	else if (kind == RecordsList_Map && list.Length == 0)
	{
		Records_LoadList(client, RecordsList_All);
	}
	else
	{
		Records_ShowList(client);
	}
}

// --- a mission -------------------------------------------------------------

static void Records_ClearMission(int client)
{
	delete g_Records[client].teams;
	delete g_Records[client].limits;
	delete g_Records[client].runs;
	delete g_Records[client].waves;
	g_Records[client].sizes = false;
	g_Records[client].hasTimes = false;
	g_Records[client].board = false;
	g_Records[client].ownId[0] = '\0';
	g_Records[client].groups = 0;
	g_Records[client].firstRuns = 0;
	g_Records[client].firstWaves = 0;
}

/** Opens a mission: its star times first, then its best runs at the same choices. */
void Records_LoadMission(int client, const char[] id, int group, int team)
{
	char mission[RECORDS_ID];
	strcopy(mission, sizeof(mission), id);
	if (mission[0] == '\0')
	{
		return; // a menu from before a second !records
	}
	Records_ClearMission(client);
	strcopy(g_Records[client].mission, RECORDS_ID, mission);
	Catalog_Label(mission, g_Records[client].name, RECORDS_NAME); // until the website names it
	g_Records[client].group = group;
	g_Records[client].team = team;
	g_Records[client].teams = new ArrayList();
	g_Records[client].limits = new ArrayList(RATING_TIMES);
	g_Records[client].runs = new ArrayList(sizeof(RecordsRow));
	g_Records[client].waves = new ArrayList(sizeof(RecordsRow));
	Records_Fetch("/mvm/star-times", Records_Choices(client), Records_OnTimes, Records_Ask(client, RecordsWait_Mission));
}

/** The mission and the difficulty for the website; both of its sides or none. */
static StringMap Records_Choices(int client)
{
	StringMap query = new StringMap();
	query.SetString("mission", g_Records[client].mission);
	int group = g_Records[client].group;
	if (group >= 0)
	{
		query.SetString("x1000", group & RECORDS_X1000 ? "1" : "0");
		query.SetString("extended", group & RECORDS_EXTENDED ? "1" : "0");
	}
	return query;
}

public void Records_OnTimes(int httpStatus, JSON body, const char[] error, any data)
{
	int client = Records_Asker(data);
	if (client == 0)
	{
		return;
	}
	if (httpStatus == 200 && body != null)
	{
		Records_ReadTimes(client, view_as<JSONObject>(body));
	}
	else if (httpStatus != 404) // 404: a mission without star times
	{
		Records_Fail(client, httpStatus);
		return;
	}
	if (g_Records[client].team < 0)
	{
		g_Records[client].team = 0;
	}
	StringMap query = Records_Choices(client);
	char text[24];
	if (g_Records[client].team > 0)
	{
		IntToString(g_Records[client].team, text, sizeof(text));
		query.SetString("team", text);
	}
	if (TitanAPI_GetSteamId64(client, text, sizeof(text)))
	{
		query.SetString("steamId", text);
	}
	// It has the player's own best: a run that was just won must be in it.
	Records_Fetch("/mvm/records/board", query, Records_OnBoard, data, 0);
}

public void Records_OnBoard(int httpStatus, JSON body, const char[] error, any data)
{
	int client = Records_Asker(data);
	if (client == 0)
	{
		return;
	}
	if (httpStatus == 200 && body != null)
	{
		Records_ReadBoard(client, view_as<JSONObject>(body));
	}
	else if (httpStatus != 404 || !g_Records[client].sizes) // 404 with star times: show those
	{
		Records_Fail(client, httpStatus);
		return;
	}
	g_Records[client].ask = 0;
	g_Records[client].teams.Sort(Sort_Ascending, Sort_Integer);
	Records_Log(client);
	Records_ShowMission(client);
}

static void Records_Log(int client)
{
	int teams = g_Records[client].teams.Length;
	int runs = g_Records[client].runs.Length;
	int waves = Records_LastWave(client);
	if (teams + runs + waves > 0 && s_hRecordsLogged.SetValue(g_Records[client].mission, 1, false))
	{
		LogMessage("titan-mvm: records menu of %s: %d team sizes, %d waves, %d runs", g_Records[client].mission, teams, waves, runs);
	}
}

#include "records-read.sp"
#include "records-menu.sp"
#include "records-waves.sp"
#include "records-run.sp"
