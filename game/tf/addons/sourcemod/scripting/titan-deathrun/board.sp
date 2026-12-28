// titan-deathrun: !drrecords [map], and !records on a Deathrun map: the ten fastest runners of a map and the
// player's own place (#4164), from GET /deathrun/board. Two keys pick the free runs and the weapon group. The
// whole list with its filters is on titan.tf/deathrun.

#define BOARD_KEY_FREE 1
#define BOARD_KEY_GROUP 2
#define BOARD_ROWS 10

static char s_sBoardMap[MAXPLAYERS + 1][64];
static int s_iBoardGroup[MAXPLAYERS + 1];
static bool s_bBoardFree[MAXPLAYERS + 1];

void Board_Init()
{
	RegConsoleCmd("sm_drrecords", Command_Board, "The fastest runners of a Deathrun map and your own best: sm_drrecords [map]");
	RegConsoleCmd("sm_drtop", Command_Board, "The fastest runners of a Deathrun map and your own best: sm_drrecords [map]");
	AddCommandListener(Board_OnRecords, "sm_records");
}

/** !records is the menu of the MvM missions; on a Deathrun map it is this one. */
public Action Board_OnRecords(int client, const char[] command, int args)
{
	if (!g_bDrMode || !Dr_IsHuman(client))
	{
		return Plugin_Continue;
	}
	Board_Open(client);
	return Plugin_Stop;
}

public Action Command_Board(int client, int args)
{
	if (!Dr_IsHuman(client))
	{
		ReplyToCommand(client, "%sThe records are a menu in the game, and a page on titan.tf/deathrun.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	Board_Open(client);
	return Plugin_Handled;
}

/** From the command: its argument is still there. */
static void Board_Open(int client)
{
	char map[64];
	GetCmdArg(1, map, sizeof(map));
	if (map[0] == '\0' && !g_bDrMode)
	{
		Titan_PrintToChat(client, "Name a Deathrun map: !drrecords dr_playstation");
		return;
	}
	if (map[0] == '\0')
	{
		strcopy(map, sizeof(map), g_sDrMap);
	}
	if (!Dr_IsMapName(map))
	{
		Titan_PrintToChat(client, "That is no map name. Try !drrecords dr_playstation");
		return;
	}
	strcopy(s_sBoardMap[client], sizeof(s_sBoardMap[]), map);
	s_iBoardGroup[client] = g_iDrGroup;
	s_bBoardFree[client] = g_bDrRound && g_bDrFree;
	Board_Ask(client);
}

static void Board_Ask(int client)
{
	char steamId[32], group[8];
	if (!g_bApi)
	{
		Titan_PrintToChat(client, "The records are on the website, and this server cannot reach it now.");
		return;
	}
	Dr_GroupId(s_iBoardGroup[client], group, sizeof(group));
	StringMap query = new StringMap();
	query.SetString("map", s_sBoardMap[client]);
	query.SetString("group", group);
	query.SetString("free", s_bBoardFree[client] ? "1" : "0");
	if (TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		query.SetString("steamId", steamId);
	}
	Titan_ShowLoading(client, "Loading the records");
	Titan_LoadingRetry(client, Board_Retry);
	TitanAPI_Get("/deathrun/board", query, Board_OnAnswer, GetClientUserId(client));
	delete query;
}

static void Board_Retry(int client, any data)
{
	Board_Ask(client);
}

public void Board_OnAnswer(int httpStatus, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (!Dr_IsHuman(client) || !Titan_HideLoading(client))
	{
		return;
	}
	if (httpStatus != 200 || body == null)
	{
		Titan_LoadingFailed(client, "The records did not load.");
		return;
	}
	JSONObject board = view_as<JSONObject>(body);
	JSONArray items = view_as<JSONArray>(board.Get("items"));
	Panel panel = new Panel();
	char map[40], kind[24], line[128], name[64], shown[64], clock[TIMES_LEN];
	TitanMenu_Fit(map, sizeof(map), s_sBoardMap[client], 24);
	Dr_KindText(s_iBoardGroup[client], s_bBoardFree[client], kind, sizeof(kind));
	FormatEx(line, sizeof(line), "Records -> %s\n%s", map, kind[0] == '\0' ? "Normal weapons" : kind);
	Titan_PanelTitle(panel, line);
	for (int i = 0; i < items.Length && i < BOARD_ROWS; i++)
	{
		JSONObject row = view_as<JSONObject>(items.Get(i));
		row.GetString("name", name, sizeof(name));
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		TitanMenu_Fit(shown, sizeof(shown), name, 16);
		Times_Text(row.GetInt("ms"), clock, sizeof(clock));
		FormatEx(line, sizeof(line), "#%d %s  %s", row.GetInt("rank"), clock, shown);
		panel.DrawText(line);
		delete row;
	}
	if (items.Length == 0)
	{
		panel.DrawText("Nobody has a time here yet.");
	}
	delete items;
	panel.DrawText(" ");
	if (board.IsNull("own"))
	{
		panel.DrawText("You have no time here yet.");
	}
	else
	{
		JSONObject own = view_as<JSONObject>(board.Get("own"));
		Times_Text(own.GetInt("ms"), clock, sizeof(clock));
		FormatEx(line, sizeof(line), "You: %s, place %d of %d", clock, own.GetInt("rank"), board.GetInt("players"));
		panel.DrawText(line);
		delete own;
	}
	panel.DrawText(" ");
	panel.CurrentKey = BOARD_KEY_FREE;
	panel.DrawItem(s_bBoardFree[client] ? "[Show normal runs]" : "[Show free runs]");
	static const char next[][] = { "[Show x10]", "[Show x1000]", "[Show normal weapons]" };
	panel.DrawItem(next[s_iBoardGroup[client]]);
	TitanMenu_PageEnd(panel, false, false);
	panel.Send(client, Board_OnKey, MENU_TIME_FOREVER);
	delete panel;
}

public int Board_OnKey(Menu menu, MenuAction action, int client, int item)
{
	if (action != MenuAction_Select)
	{
		return 0;
	}
	if (item == BOARD_KEY_FREE)
	{
		s_bBoardFree[client] = !s_bBoardFree[client];
		Board_Ask(client);
	}
	else if (item == BOARD_KEY_GROUP)
	{
		s_iBoardGroup[client] = (s_iBoardGroup[client] + 1) % (DR_GROUP_X1000 + 1);
		Board_Ask(client);
	}
	return 0;
}
