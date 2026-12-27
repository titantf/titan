// titan-dodgeball: `!dtop` top players (legacy dodgeball/top.sp, §16 row
// 182): 6 players per page sorted by skill rating, record speed or season high
// (season 2), of season 2 or the one looked at last. Back on the first page
// picks the season. Pages come from
// GET /dodgeball/leaderboard?season&metric&page (cached 60 s by titan-api).

static const char g_sMetrics[][] = { "sr", "speed", "high" };
static const char g_sMetricTitles[][] = { "Skill Rating", "Record Speed", "Season High" };
static const char g_sMetricNext[][] = { "[Sort by Record Speed]", "[Sort by Season High]", "[Sort by SR]" };

int g_iTopSeason[MAXPLAYERS + 1];
int g_iTopMetric[MAXPLAYERS + 1];
int g_iTopPage[MAXPLAYERS + 1];
bool g_bTopFull[MAXPLAYERS + 1];

/** Players on one page (the API's page size); the keys under them stay the same on every page. */
#define TOP_ROWS 6
#define TOP_KEY_SORT 7

void Top_Init()
{
	RegConsoleCmd("sm_dtop", Command_DodgeballTop, "Dodgeball top players");
}

void Top_ResetClient(int client)
{
	g_iTopSeason[client] = 2;
	g_iTopMetric[client] = 0;
	g_iTopPage[client] = 0;
	g_bTopFull[client] = false;
}

public Action Command_DodgeballTop(int client, int args)
{
	if (!Db_IsHuman(client))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "The top players are a menu in the game.");
		return Plugin_Handled;
	}
	g_iTopPage[client] = 0;
	Top_Request(client);
	return Plugin_Handled;
}

static void Top_ShowSeasons(int client)
{
	Panel panel = new Panel();
	Titan_PanelTitle(panel, "Top Players Menu -> Seasons");
	panel.DrawItem("Season 1");
	panel.DrawItem("Season 2");
	TitanMenu_PageEnd(panel, false, false);
	panel.Send(client, Panel_Seasons, MENU_TIME_FOREVER);
	delete panel;
}

public int Panel_Seasons(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select && (item == 1 || item == 2))
	{
		g_iTopSeason[client] = item;
		g_iTopMetric[client] = 0;
		g_iTopPage[client] = 0;
		Top_Request(client);
	}
	return 0;
}

void Top_Request(int client)
{
	if (!g_bApi)
	{
		Db_PrintToChat(client, "The leaderboard is temporarily unavailable.");
		return;
	}
	// Season 1 only has SR and speed.
	if (g_iTopSeason[client] == 1 && g_iTopMetric[client] > 1)
	{
		g_iTopMetric[client] = 0;
	}
	StringMap query = new StringMap();
	char value[8];
	IntToString(g_iTopSeason[client], value, sizeof(value));
	query.SetString("season", value);
	query.SetString("metric", g_sMetrics[g_iTopMetric[client]]);
	IntToString(g_iTopPage[client], value, sizeof(value));
	query.SetString("page", value);
	Titan_ShowLoading(client, "Loading the leaderboard");
	Titan_LoadingRetry(client, Top_Retry);
	TitanAPI_Get("/dodgeball/leaderboard", query, Top_OnPage, GetClientUserId(client), 60, 0, 60);
	delete query;
}

static void Top_Retry(int client, any data)
{
	Top_Request(client);
}

public void Top_OnPage(int httpStatus, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (!Db_IsHuman(client) || !Titan_HideLoading(client))
	{
		return;
	}
	if (httpStatus != 200 || body == null)
	{
		Titan_LoadingFailed(client, "The leaderboard did not load.");
		return;
	}
	JSONObject page = view_as<JSONObject>(body);
	JSONArray items = view_as<JSONArray>(page.Get("items"));
	Panel panel = new Panel();
	char title[160];
	Format(title, sizeof(title), "Top Players Menu -> %s\nSeason %d: SR (best speed)", g_sMetricTitles[g_iTopMetric[client]],
		g_iTopSeason[client]);
	Titan_PanelTitle(panel, title);
	int count = items == null ? 0 : items.Length;
	char name[64], shown[64], line[96];
	for (int i = 0; i < count && i < TOP_ROWS; i++)
	{
		JSONObject row = view_as<JSONObject>(items.Get(i));
		row.GetString("name", name, sizeof(name));
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		int sr = g_iTopMetric[client] == 2 ? row.GetInt("high") : row.GetInt("sr");
		TitanMenu_Fit(shown, sizeof(shown), name, 12);
		Format(line, sizeof(line), "#%d %s: %d (%d mph)", row.GetInt("rank"), shown, sr, row.GetInt("speed"));
		panel.DrawText(line);
		delete row;
	}
	delete items;
	if (count == 0)
	{
		panel.DrawText("Nobody is on this page yet.");
	}
	g_bTopFull[client] = count >= TOP_ROWS;
	int metrics = g_iTopSeason[client] == 1 ? 2 : 3;
	panel.DrawText(" ");
	panel.CurrentKey = TOP_KEY_SORT;
	panel.DrawItem(g_iTopSeason[client] == 1 && g_iTopMetric[client] == 1 ? "[Sort by SR]" : g_sMetricNext[g_iTopMetric[client] % metrics]);
	TitanMenu_PageEnd(panel, true, g_bTopFull[client]);
	panel.Send(client, Panel_Top, MENU_TIME_FOREVER);
	delete panel;
}

public int Panel_Top(Menu menu, MenuAction action, int client, int item)
{
	if (action != MenuAction_Select)
	{
		return 0;
	}
	if (item == TOP_KEY_SORT)
	{
		int metrics = g_iTopSeason[client] == 1 ? 2 : 3;
		g_iTopMetric[client] = (g_iTopMetric[client] + 1) % metrics;
		g_iTopPage[client] = 0;
		Top_Request(client);
	}
	else if (item == TITAN_MENU_KEY_BACK)
	{
		if (g_iTopPage[client] == 0)
		{
			Top_ShowSeasons(client);
		}
		else
		{
			g_iTopPage[client]--;
			Top_Request(client);
		}
	}
	else if (item == TITAN_MENU_KEY_NEXT && g_bTopFull[client])
	{
		g_iTopPage[client]++;
		Top_Request(client);
	}
	return 0;
}
