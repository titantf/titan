// titan-players: open a player's profile from the in-game boards (#254). The
// XP leaderboards (rank.sp, overall and per country) and the time played
// board (playtime_board.sp) keep the SteamID64 of each row they draw; picking
// a row opens that player's profile. A player on this server gets the full
// profile of profile.sp. Anyone else gets the public one, read from
// GET /players/:id/snapshot?sections=profile,social,stats (no balances).
// Back returns to the board page the row was on.

#define BOARD_ROWS 6
#define BOARD_NONE 0
#define BOARD_XP 1
#define BOARD_TIME 2

enum struct BoardProfile
{
	char steamId[24];
	char name[64];
	char userId[32];
	char country[64];
	bool plus;
	int level;
	int score;
	int spentXp;
	float progress;
	int rankGlobal;
	int rankNational;
	int kills;
	int assists;
	int deaths;
	int roundsWon;
	int robotKills;
	int robotAssists;
	int robotDeaths;
}

static int g_iBoardKind[MAXPLAYERS + 1];
static char g_sBoardRow[MAXPLAYERS + 1][BOARD_ROWS][24];
static BoardProfile g_BoardProfile[MAXPLAYERS + 1];
static int g_iBoardAsked[MAXPLAYERS + 1]; // number of the last request: an older answer is dropped

void Board_OnDisconnect(int client)
{
	Board_Begin(client, BOARD_NONE);
	BoardProfile empty;
	g_BoardProfile[client] = empty;
}

/** A board page is drawn: forget the rows of the last one. */
void Board_Begin(int client, int kind)
{
	g_iBoardKind[client] = kind;
	for (int i = 0; i < BOARD_ROWS; i++)
	{
		g_sBoardRow[client][i][0] = '\0';
	}
}

/** Remember the player of row `row` (0 based) of the page being drawn. */
void Board_SetRow(int client, int row, JSONObject item)
{
	if (row < 0 || row >= BOARD_ROWS)
	{
		return;
	}
	g_sBoardRow[client][row][0] = '\0';
	if (item.HasKey("steamId"))
	{
		item.GetString("steamId", g_sBoardRow[client][row], sizeof(g_sBoardRow[][]));
	}
}

/** Draw the board the profile was opened from again, on the same page. */
void Board_Back(int client)
{
	switch (g_iBoardKind[client])
	{
		case BOARD_XP:
		{
			Leaderboards_Reopen(client);
		}
		case BOARD_TIME:
		{
			TopTime_Reopen(client);
		}
	}
}

static int Board_FindClient(const char[] steamId)
{
	char id[24];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Players_IsHuman(i) && TitanAPI_GetSteamId64(i, id, sizeof(id)) && StrEqual(id, steamId))
		{
			return i;
		}
	}
	return 0;
}

/**
 * Panel key `item` (1 to 6) of the board was picked: open that row's player.
 * False when the row has no player, so the caller draws the board again.
 */
bool Board_Open(int client, int item)
{
	int row = item - 1;
	if (row < 0 || row >= BOARD_ROWS || g_sBoardRow[client][row][0] == '\0')
	{
		return false;
	}
	char steamId[24];
	strcopy(steamId, sizeof(steamId), g_sBoardRow[client][row]);
	int target = Board_FindClient(steamId);
	if (target > 0)
	{
		Profile_Show(client, target, ProfileFrom_Board);
		return true;
	}
	if (!g_bApi)
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return true;
	}
	char path[96];
	Format(path, sizeof(path), "/players/%s/snapshot", steamId);
	StringMap query = new StringMap();
	query.SetString("sections", "profile,social,stats");
	Titan_ShowLoading(client, "Loading the profile");
	Titan_LoadingRetry(client, Board_Retry, item);
	g_iBoardAsked[client] = (g_iBoardAsked[client] + 1) & 0x7FFF;
	TitanAPI_Get(path, query, OnBoardProfile, GetClientUserId(client) | (g_iBoardAsked[client] << 16), 30);
	delete query;
	return true;
}

/** Retry on the loading panel: `item` is the board key that was picked. */
static void Board_Retry(int client, any item)
{
	Board_Open(client, item);
}

/** Section `name` of the snapshot's `flat` values, or null when it failed. */
static JSONObject Board_Section(JSONObject flat, const char[] name)
{
	if (flat == null || !flat.HasKey(name))
	{
		return null;
	}
	return view_as<JSONObject>(flat.Get(name));
}

/** A flat value is always a string ("12", "0.5", "1" / "0" for booleans). */
static bool Board_String(JSONObject section, const char[] key, char[] out, int maxlen)
{
	out[0] = '\0';
	if (section == null || !section.HasKey(key))
	{
		return false;
	}
	section.GetString(key, out, maxlen);
	return out[0] != '\0';
}

static int Board_Int(JSONObject section, const char[] key, int fallback = 0)
{
	char value[32];
	return Board_String(section, key, value, sizeof(value)) ? StringToInt(value) : fallback;
}

static float Board_Float(JSONObject section, const char[] key)
{
	char value[32];
	return Board_String(section, key, value, sizeof(value)) ? StringToFloat(value) : 0.0;
}

public void OnBoardProfile(int status, JSON body, const char[] error, any data)
{
	int asked = data;
	int client = GetClientOfUserId(asked & 0xFFFF);
	if (client == 0 || (asked >>> 16) != g_iBoardAsked[client] || !Titan_HideLoading(client))
	{
		return;
	}
	if (status == 404)
	{
		Players_Reply(client, "That player has no profile yet.");
		Board_Back(client);
		return;
	}
	if (status != 200 || body == null)
	{
		Titan_LoadingFailed(client, "The profile did not load.");
		return;
	}
	JSONObject obj = view_as<JSONObject>(body);
	JSONObject flat = null;
	if (obj.HasKey("flat"))
	{
		flat = view_as<JSONObject>(obj.Get("flat"));
	}
	JSONObject profile = Board_Section(flat, "profile");
	JSONObject social = Board_Section(flat, "social");
	JSONObject stats = Board_Section(flat, "stats");
	BoardProfile p;
	if (obj.HasKey("steamId"))
	{
		obj.GetString("steamId", p.steamId, sizeof(p.steamId));
	}
	if (!Board_String(profile, "profile.name", p.name, sizeof(p.name)))
	{
		strcopy(p.name, sizeof(p.name), "Unknown");
	}
	TitanAPI_SanitizeRemoteText(p.name, sizeof(p.name));
	Board_String(profile, "profile.userId", p.userId, sizeof(p.userId));
	if (!Board_String(social, "social.rank.country", p.country, sizeof(p.country)))
	{
		Board_String(profile, "profile.country", p.country, sizeof(p.country));
	}
	TitanAPI_SanitizeRemoteText(p.country, sizeof(p.country));
	p.plus = Board_Int(profile, "profile.plus.active") == 1;
	p.level = Board_Int(profile, "profile.level", 1);
	p.score = Board_Int(profile, "profile.score");
	p.spentXp = Board_Int(profile, "profile.rebirth.spentXp");
	p.progress = Board_Float(profile, "profile.levelProgress");
	p.rankGlobal = Board_Int(social, "social.rank.global");
	p.rankNational = Board_Int(social, "social.rank.national");
	p.kills = Board_Int(stats, "stats.kills");
	p.assists = Board_Int(stats, "stats.assists");
	p.deaths = Board_Int(stats, "stats.deaths");
	p.roundsWon = Board_Int(stats, "stats.roundsWon");
	p.robotKills = Board_Int(stats, "stats.robotKills");
	p.robotAssists = Board_Int(stats, "stats.robotAssists");
	p.robotDeaths = Board_Int(stats, "stats.robotDeaths");
	delete profile;
	delete social;
	delete stats;
	delete flat;
	if (p.steamId[0] == '\0')
	{
		Titan_LoadingFailed(client, "The profile did not load.");
		return;
	}
	g_BoardProfile[client] = p;
	Board_ShowProfile(client);
}

/** "#1,234", or "-" without a rank. */
static void Board_Rank(int rank, char[] out, int maxlen)
{
	if (rank <= 0)
	{
		strcopy(out, maxlen, "-");
		return;
	}
	char number[16];
	Titan_FormatNumber(rank, number, sizeof(number));
	Format(out, maxlen, "#%s", number);
}

/** The public profile of a player who is not on this server. */
static void Board_ShowProfile(int client)
{
	BoardProfile p;
	p = g_BoardProfile[client];
	int current, levelSpan;
	Profile_LevelSpan(p.level, p.score, p.spentXp, p.progress, current, levelSpan);
	char level[TITAN_LEVEL_TEXT], xp[16], span[16], total[16], rank[20], national[20];
	TitanLevel_Format(p.level, level, sizeof(level));
	Titan_FormatNumber(current, xp, sizeof(xp));
	Titan_FormatNumber(levelSpan, span, sizeof(span));
	Titan_FormatNumber(p.score, total, sizeof(total));
	Board_Rank(p.rankGlobal, rank, sizeof(rank));
	Board_Rank(p.rankNational, national, sizeof(national));

	Menu menu = new Menu(Menu_BoardProfile, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, FIT_NAME ... " (%s)\nLevel %s, %s / %s XP\nTotal XP: %s\nRank: %s, %s in " ... FIT_NAME ... "\nUser Id: %s\n \n",
		p.name, p.plus ? "Titan Plus" : "Player", level, xp, span, total, rank, national,
		p.country[0] != '\0' ? p.country : "Unknown", p.userId[0] != '\0' ? p.userId : "-");
	Profile_AddStatistics(menu, "stats", p.kills, p.assists, p.deaths, p.roundsWon, p.robotKills, p.robotAssists, p.robotDeaths);
	menu.AddItem("web", "[Web UI: Profile]");
	menu.ExitBackButton = true;
	Titan_FitMenu(menu, "board profile");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_BoardProfile(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char path[64];
			Format(path, sizeof(path), "/u/%s", g_BoardProfile[client].steamId);
			Motd_OpenSite(client, path);
			Board_ShowProfile(client);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Board_Back(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}
