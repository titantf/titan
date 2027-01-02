// titan-players: `!rank <name>` and `!nr <name>` (#1915): the rank of another player
// on this server, read from GET /players/:id/rank. Only the player who asks reads
// the answer; one's own rank stays a line for everyone (rank.sp).

/** The menu of several players that fit asks for the rank in their country. */
static bool g_bRankNational[MAXPLAYERS + 1];

/** Text after the command: look the player up. False when it is the player's own rank that is asked for. */
bool RankOther_Command(int client, int args, bool national)
{
	char typed[TITAN_SEARCH_LEN];
	if (!Players_IsHuman(client) || !Lists_Typed(args, typed, sizeof(typed)))
	{
		return false;
	}
	ArrayList hits = new ArrayList();
	int found = Lists_Players(typed, hits);
	int target = found == 1 ? GetClientOfUserId(hits.Get(0)) : 0;
	if (found > 1)
	{
		RankOther_ShowList(client, typed, hits, national);
	}
	delete hits;
	if (found > 1)
	{
		return true;
	}
	if (target == client)
	{
		return false;
	}
	if (target == 0)
	{
		Players_Reply(client, "Nobody here is called %s%s%s. Type %s!top%s to see all players.", C_BLUE, typed, C_WHITE, C_BLUE, C_WHITE);
		return true;
	}
	RankOther_Ask(client, target, national);
	return true;
}

static void RankOther_ShowList(int client, const char[] typed, ArrayList hits, bool national)
{
	g_bRankNational[client] = national;
	Menu menu = new Menu(Menu_RankOther);
	char title[TITAN_MENU_WIDTH * 4 + 4], id[16], plain[MAX_NAME_LENGTH];
	Lists_Row(title, sizeof(title), "Rank -> ", typed, "");
	Titan_MenuTitle(menu, "%s", title);
	for (int i = 0; i < hits.Length; i++)
	{
		IntToString(hits.Get(i), id, sizeof(id));
		GetClientName(GetClientOfUserId(hits.Get(i)), plain, sizeof(plain));
		menu.AddItem(id, plain);
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_RankOther(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		char id[16];
		menu.GetItem(item, id, sizeof(id));
		int target = GetClientOfUserId(StringToInt(id));
		if (target > 0)
		{
			RankOther_Ask(client, target, g_bRankNational[client]);
		}
		else
		{
			Players_Reply(client, "That player has left the server.");
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

static void RankOther_Ask(int client, int target, bool national)
{
	char steamId[24], path[96];
	if (Rank_Cooldown(client))
	{
		return;
	}
	if (!g_bApi || !TitanAPI_GetSteamId64(target, steamId, sizeof(steamId)))
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return;
	}
	Format(path, sizeof(path), "/players/%s/rank", steamId);
	// User ids have 16 bits: who asks and about whom fit in the one value a request keeps.
	int who = (GetClientUserId(client) << 16) | GetClientUserId(target);
	TitanAPI_Get(path, null, national ? OnOtherNationalRank : OnOtherRank, who);
}

/** Who asked and about whom. False when one of them left, or there is no rank (said in chat). */
static bool RankOther_Read(int status, JSON body, int who, int &client, int &target)
{
	client = GetClientOfUserId(who >>> 16);
	target = GetClientOfUserId(who & 0xFFFF);
	if (client == 0)
	{
		return false;
	}
	if (target == 0 || status != 200 || body == null)
	{
		Players_Reply(client, target == 0 ? "That player has left the server." : "The rank did not load. Try again in a moment.");
		return false;
	}
	return true;
}

public void OnOtherRank(int status, JSON body, const char[] error, any who)
{
	int client, target;
	if (!RankOther_Read(status, body, who, client, target))
	{
		return;
	}
	JSONObject rank = view_as<JSONObject>(body);
	char name[MAX_NAME_LENGTH * 4], place[16], total[16], score[16], level[TITAN_LEVEL_TEXT];
	Titan_FormatNumber(rank.GetInt("global"), place, sizeof(place));
	Titan_FormatNumber(rank.GetInt("globalTotal"), total, sizeof(total));
	Titan_FormatNumber(g_Player[target].score, score, sizeof(score));
	TitanLevel_Format(g_Player[target].level, level, sizeof(level), _, g_Player[target].season);
	TitanChat_StyledName(target, name, sizeof(name), C_GREEN);
	Titan_PrintNamed(client, "%s(Progression) %s %sis ranked %s%s/%s %swith a total of %s%s %sXP (level %s).", TITAN_PLAIN, name, C_WHITE,
		C_BLUE, place, total, C_WHITE, C_BLUE, score, C_WHITE, level);
}

public void OnOtherNationalRank(int status, JSON body, const char[] error, any who)
{
	int client, target;
	if (!RankOther_Read(status, body, who, client, target))
	{
		return;
	}
	JSONObject rank = view_as<JSONObject>(body);
	char name[MAX_NAME_LENGTH * 4], place[16], total[16], country[64];
	rank.GetString("country", country, sizeof(country));
	TitanAPI_SanitizeRemoteText(country, sizeof(country));
	Titan_FormatNumber(rank.GetInt("national"), place, sizeof(place));
	Titan_FormatNumber(rank.GetInt("nationalTotal"), total, sizeof(total));
	TitanChat_StyledName(target, name, sizeof(name), C_GREEN);
	Titan_PrintNamed(client, "%s(Progression) %s %sis ranked %s%s/%s %sin %s.", TITAN_PLAIN, name, C_WHITE, C_BLUE, place, total,
		C_WHITE, country[0] != '\0' ? country : "Unknown Country");
}
