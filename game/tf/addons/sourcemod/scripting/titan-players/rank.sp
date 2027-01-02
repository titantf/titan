// titan-players: rank, national rank, leaderboards and top nations (legacy
// titan/progression/command.sp, rows 199–206). Reads: GET /players/:id/rank,
// GET /leaderboards/players?country&page&size=6, GET /leaderboards/nations.
// `sm_boost(s)` (same legacy file) belongs to titan-economy. Picking a
// leaderboard row opens that player's profile (board_profile.sp, #254).
//
// With text (#1915): `!rank <name>` tells the asker the rank of a player who is
// here (rank_other.sp), `!top <place>` opens the page with that place, and
// `!top <country>` or `!ntop <country>` that country's players. The list of
// countries is in rank_nations.sp.

/** Players on one page of the leaderboard. */
#define LEADERBOARD_ROWS 6
/** Last page (from 0) that titan.tf gives. */
#define LEADERBOARD_LAST_PAGE 1000

static float g_fLastFunCommand[MAXPLAYERS + 1];
static int g_iPage[MAXPLAYERS + 1];
static char g_sCountry[MAXPLAYERS + 1][64]; // code (or name) of the country on the board, "" for all
static char g_sCountryName[MAXPLAYERS + 1][64];

void Rank_Init()
{
	RegConsoleCmd("sm_pos", Command_Rank, "Show your rank, or another player's: sm_rank [name]");
	RegConsoleCmd("sm_position", Command_Rank, "Show your rank, or another player's: sm_rank [name]");
	RegConsoleCmd("sm_rank", Command_Rank, "Show your rank, or another player's: sm_rank [name]");
	RegConsoleCmd("sm_place", Command_Rank, "Show your rank, or another player's: sm_rank [name]");
	RegConsoleCmd("sm_xp", Command_Rank, "Show your rank, or another player's: sm_rank [name]");
	RegConsoleCmd("sm_exp", Command_Rank, "Show your rank, or another player's: sm_rank [name]");
	RegConsoleCmd("sm_level", Command_Rank, "Show your rank, or another player's: sm_rank [name]");
	RegConsoleCmd("sm_nr", Command_NationalRank, "Show your national rank, or another player's: sm_nr [name]");
	RegConsoleCmd("sm_nrank", Command_NationalRank, "Show your national rank, or another player's: sm_nr [name]");
	static const char boards[][] =
	{
		"sm_lb", "sm_leaderboard", "sm_leaderboards", "sm_top", "sm_top3", "sm_top5", "sm_top10", "sm_top25",
		"sm_top50", "sm_top100", "sm_top200", "sm_top500"
	};
	for (int i = 0; i < sizeof(boards); i++)
	{
		RegConsoleCmd(boards[i], Command_Leaderboards, "Show the leaderboards, from a place or of a country: sm_top [place or country]");
	}
	static const char nations[][] =
	{
		"sm_ntop", "sm_nation", "sm_nationtop", "sm_national", "sm_nationaltop", "sm_topn", "sm_topnation", "sm_topnations"
	};
	// No sm_nt: the titan-items Name Tag shortcut owns it.
	for (int i = 0; i < sizeof(nations); i++)
	{
		RegConsoleCmd(nations[i], Command_TopNations, "Show the top nations, or the players of one: sm_ntop [country]");
	}
}

void Rank_OnDisconnect(int client)
{
	g_fLastFunCommand[client] = 0.0;
	g_iPage[client] = 0;
	g_sCountry[client][0] = '\0';
	g_sCountryName[client][0] = '\0';
	TopNations_Start(client);
}

bool Rank_Cooldown(int client)
{
	float since = GetEngineTime() - g_fLastFunCommand[client];
	if (g_fLastFunCommand[client] > 0.0 && since < FUN_COMMAND_COOLDOWN)
	{
		Players_Reply(client, "You can only do this again in %.1f seconds.", FUN_COMMAND_COOLDOWN - since);
		return true;
	}
	g_fLastFunCommand[client] = GetEngineTime();
	return false;
}

static bool Rank_Request(int client, bool national)
{
	char steamId[24], path[96];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return false;
	}
	Format(path, sizeof(path), "/players/%s/rank", steamId);
	TitanAPI_Get(path, null, national ? OnNationalRank : OnRank, GetClientUserId(client));
	return true;
}

public Action Command_Rank(int client, int args)
{
	if (RankOther_Command(client, args, false))
	{
		return Plugin_Handled;
	}
	if (Players_IsHuman(client) && !Rank_Cooldown(client) && Rank_Request(client, false))
	{
		Players_Reply(client, "Fetching Your Rank..");
	}
	return Plugin_Handled;
}

public Action Command_NationalRank(int client, int args)
{
	if (RankOther_Command(client, args, true))
	{
		return Plugin_Handled;
	}
	if (Players_IsHuman(client) && !Rank_Cooldown(client) && Rank_Request(client, true))
	{
		Players_Reply(client, "Fetching Your National Rank..");
	}
	return Plugin_Handled;
}

/** False, with a line in chat, when the website did not answer the rank. */
static bool Rank_Loaded(int client, int status, JSON body)
{
	if (status == 200 && body != null)
	{
		return true;
	}
	Players_Reply(client, "The rank did not load. Try again in a moment.");
	return false;
}

public void OnRank(int status, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !Rank_Loaded(client, status, body))
	{
		return;
	}
	JSONObject rank = view_as<JSONObject>(body);
	g_Player[client].rankGlobal = rank.GetInt("global");
	g_Player[client].rankGlobalTotal = rank.GetInt("globalTotal");
	int current, span;
	Profile_LevelXp(client, current, span);
	char bar[512], level[TITAN_LEVEL_TEXT], xp[16], spanText[16], place[16], total[16], score[16];
	Players_ProgressBar(g_Player[client].levelProgress, bar, sizeof(bar));
	TitanLevel_FormatChat(g_Player[client].level, "CCCCCC", level, sizeof(level), _, g_Player[client].season);
	Titan_FormatNumber(current, xp, sizeof(xp));
	Titan_FormatNumber(span, spanText, sizeof(spanText));
	Titan_FormatNumber(g_Player[client].rankGlobal, place, sizeof(place));
	Titan_FormatNumber(g_Player[client].rankGlobalTotal, total, sizeof(total));
	Titan_FormatNumber(g_Player[client].score, score, sizeof(score));
	char name[MAX_NAME_LENGTH * 4];
	TitanChat_StyledName(client, name, sizeof(name), C_GREEN);
	Titan_PrintNamed(0, "\x01%s%s's Level: \x07CCCCCC%s", name, C_WHITE, level);
	PrintToChatAll("\x01%s%s %s %s%s \x07CCCCCC(%s%02.1f%%\x07CCCCCC)", C_WHITE, xp, bar, C_WHITE, spanText, C_WHITE,
		g_Player[client].levelProgress * 100.0);
	Titan_PrintNamed(0, "%s(Progression) %s %sis ranked %s%s/%s %swith a total of %s%s %sXP.", TITAN_PLAIN, name, C_WHITE,
		C_BLUE, place, total, C_WHITE, C_BLUE, score, C_WHITE);
	PrintToChat(client, "%s Type %s!around%s to see the players ranked around you.", CHAT_TAG, C_BLUE, C_WHITE);
}

public void OnNationalRank(int status, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !Rank_Loaded(client, status, body))
	{
		return;
	}
	JSONObject rank = view_as<JSONObject>(body);
	char country[64], place[16], total[16];
	rank.GetString("country", country, sizeof(country));
	TitanAPI_SanitizeRemoteText(country, sizeof(country));
	Titan_FormatNumber(rank.GetInt("national"), place, sizeof(place));
	Titan_FormatNumber(rank.GetInt("nationalTotal"), total, sizeof(total));
	char name[MAX_NAME_LENGTH * 4];
	TitanChat_StyledName(client, name, sizeof(name), C_GREEN);
	Titan_PrintNamed(0, "%s(Progression) %s %sis ranked %s%s/%s %sin %s.", TITAN_PLAIN, name, C_WHITE, C_BLUE, place, total,
		C_WHITE, country[0] != '\0' ? country : "Unknown Country");
}

/* ------------------------------- leaderboards ------------------------------ */

public Action Command_Leaderboards(int client, int args)
{
	if (!Players_IsHuman(client))
	{
		return Plugin_Handled;
	}
	g_iPage[client] = 0;
	g_sCountry[client][0] = '\0';
	TopNations_Start(client);
	char typed[TITAN_SEARCH_LEN];
	if (Lists_Typed(args, typed, sizeof(typed)))
	{
		int page = Lists_PageOf(typed, LEADERBOARD_ROWS, LEADERBOARD_LAST_PAGE);
		if (page == -1)
		{
			TopNations_Start(client, typed);
			TopNations_Fetch(client);
			return Plugin_Handled;
		}
		g_iPage[client] = page;
	}
	Leaderboards_Fetch(client);
	return Plugin_Handled;
}

/** The first page of one country. */
void Leaderboards_OpenCountry(int client, const char[] code, const char[] name)
{
	strcopy(g_sCountry[client], sizeof(g_sCountry[]), code);
	strcopy(g_sCountryName[client], sizeof(g_sCountryName[]), name);
	g_iPage[client] = 0;
	Leaderboards_Fetch(client);
}

/** The leaderboard page the player was on (Back from a profile). */
void Leaderboards_Reopen(int client)
{
	Leaderboards_Fetch(client);
}

static void Leaderboards_Retry(int client, any data)
{
	Leaderboards_Fetch(client);
}

static void Leaderboards_Fetch(int client)
{
	if (!g_bApi)
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return;
	}
	StringMap query = new StringMap();
	char page[8], size[8];
	IntToString(g_iPage[client], page, sizeof(page));
	IntToString(LEADERBOARD_ROWS, size, sizeof(size));
	query.SetString("page", page);
	query.SetString("size", size);
	if (g_sCountry[client][0] != '\0')
	{
		query.SetString("country", g_sCountry[client]);
	}
	Titan_ShowLoading(client, "Loading the leaderboard");
	Titan_LoadingRetry(client, Leaderboards_Retry);
	TitanAPI_Get("/leaderboards/players", query, OnLeaderboards, GetClientUserId(client), 30, 0, 30);
	delete query;
}

public void OnLeaderboards(int status, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !Titan_HideLoading(client))
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Titan_LoadingFailed(client, "The leaderboard did not load.");
		return;
	}
	JSONObject obj = view_as<JSONObject>(body);
	bool hasMore = obj.GetBool("hasMore");
	JSONArray items = view_as<JSONArray>(obj.Get("items"));
	Panel panel = new Panel();
	char line[192], name[MAX_NAME_LENGTH], score[24], level[TITAN_LEVEL_TEXT], before[16], after[TITAN_LEVEL_TEXT + 32];
	bool national = g_sCountry[client][0] != '\0';
	Lists_Row(line, sizeof(line), "Leaderboards -> ", national ? g_sCountryName[client] : "Career", "");
	Titan_PanelTitle(panel, line);
	Board_Begin(client, BOARD_XP);
	int count = items == null ? 0 : items.Length;
	if (count > LEADERBOARD_ROWS)
	{
		count = LEADERBOARD_ROWS;
	}
	for (int i = 0; i < count; i++)
	{
		JSONObject row = view_as<JSONObject>(items.Get(i));
		Board_SetRow(client, i, row);
		row.GetString("name", name, sizeof(name));
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		Titan_FormatBigNumber(row.GetInt("score"), score, sizeof(score));
		TitanLevel_Format(row.GetInt("level"), level, sizeof(level));
		Format(before, sizeof(before), "#%d ", row.GetInt("rank"));
		Format(after, sizeof(after), "  %s XP Lv %s", score, level);
		Lists_Row(line, sizeof(line), before, name, after);
		panel.DrawItem(line);
		delete row;
	}
	delete items;
	if (count == 0)
	{
		panel.DrawText(g_iPage[client] > 0 ? "No more players here." : "Nobody is ranked here yet.");
	}
	panel.CurrentKey = 7;
	panel.DrawItem(national ? "Career Top Players" : "Top Nations");
	TitanMenu_PageEnd(panel, true, hasMore);
	panel.Send(client, Panel_Leaderboards, MENU_TIME_FOREVER);
	delete panel;
}

public int Panel_Leaderboards(Menu menu, MenuAction action, int client, int item)
{
	if (action != MenuAction_Select)
	{
		return 0;
	}
	switch (item)
	{
		case 7:
		{
			g_iPage[client] = 0;
			if (g_sCountry[client][0] != '\0')
			{
				g_sCountry[client][0] = '\0';
				Leaderboards_Fetch(client);
			}
			else
			{
				Command_TopNations(client, 0);
			}
		}
		case TITAN_MENU_KEY_BACK:
		{
			if (g_iPage[client] > 0)
			{
				g_iPage[client]--;
				Leaderboards_Fetch(client);
			}
			else if (g_sCountry[client][0] != '\0')
			{
				// The list of countries, at the page this one was on.
				g_sCountry[client][0] = '\0';
				TopNations_Fetch(client);
			}
			else
			{
				Today_Show(client);
			}
		}
		case TITAN_MENU_KEY_NEXT:
		{
			g_iPage[client]++;
			Leaderboards_Fetch(client);
		}
		case 1, 2, 3, 4, 5, 6:
		{
			if (!Board_Open(client, item))
			{
				Leaderboards_Fetch(client);
			}
		}
		default:
		{
			g_iPage[client] = 0;
		}
	}
	return 0;
}
