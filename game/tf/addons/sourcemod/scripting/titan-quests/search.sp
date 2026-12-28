// "!quests <text>" (titantf/titan#1915): the daily and group contracts whose
// text fits what the player typed, from the slots in memory. One hit opens its
// page, several show a list with only those, none says so and shows them all.
// Back from a contract opened from that list returns to it.

/** Rows of a search: the daily slots, then the group contracts. */
#define SEARCH_ROWS (QUESTS_MAX + GROUP_MAX)

/** What the player typed, "" while they look at the normal list. */
static char s_sTyped[MAXPLAYERS + 1][TITAN_SEARCH_LEN];
/** First row of the page of the hits the player was on. */
static int s_iHitsFirst[MAXPLAYERS + 1];

void Search_Reset(int client)
{
	s_sTyped[client][0] = '\0';
	s_iHitsFirst[client] = 0;
}

void Search_Open(int client, const char[] typed)
{
	Search_Reset(client);
	strcopy(s_sTyped[client], sizeof(s_sTyped[]), typed);
	TitanAPI_SanitizeRemoteText(s_sTyped[client], sizeof(s_sTyped[]));
	Titan_LoadingUntil(client, Menu_Ready, Search_Answer, 0, "Loading daily contracts");
}

static void Search_Answer(int client, any data)
{
	int hits[SEARCH_ROWS];
	int count = Search_Find(client, hits);
	if (count == 0)
	{
		Titan_PrintToChat(client, "You have no contract like \"%s\". These are your contracts.", s_sTyped[client]);
		Menu_ShowQuests(client);
	}
	else if (count == 1)
	{
		Search_Reset(client);
		Search_OpenRow(client, hits[0]);
	}
	else
	{
		Search_Draw(client, hits, count);
	}
}

/** Draw the hits again; false when the player did not come from a search, or nothing fits any more. */
bool Search_Back(int client)
{
	int hits[SEARCH_ROWS];
	int count = s_sTyped[client][0] == '\0' ? 0 : Search_Find(client, hits);
	if (count == 0)
	{
		return false;
	}
	Search_Draw(client, hits, count);
	return true;
}

/** The rows that fit, the best first; "heavys" also finds "Heavy". */
static int Search_Find(int client, int hits[SEARCH_ROWS])
{
	char typed[TITAN_SEARCH_LEN];
	strcopy(typed, sizeof(typed), s_sTyped[client]);
	int count = Search_Collect(client, typed, hits);
	if (count == 0 && TitanSearch_Singular(typed))
	{
		count = Search_Collect(client, typed, hits);
	}
	return count;
}

static int Search_Collect(int client, const char[] typed, int hits[SEARCH_ROWS])
{
	int fits[SEARCH_ROWS];
	for (int row = 0; row < SEARCH_ROWS; row++)
	{
		fits[row] = Search_FitRow(client, row, typed);
	}
	int count = 0;
	for (int fit = TitanFit_Word; fit > TitanFit_None; fit--)
	{
		for (int row = 0; row < SEARCH_ROWS; row++)
		{
			if (fits[row] == fit)
			{
				hits[count++] = row;
			}
		}
	}
	return count;
}

static int Search_FitRow(int client, int row, const char[] typed)
{
	if (row < QUESTS_MAX)
	{
		int index = Quest_Index(client, row);
		return g_Quest[index].used ? TitanSearch_Fit(g_Quest[index].description, typed) : TitanFit_None;
	}
	int slot = row - QUESTS_MAX;
	if (slot >= Group_Count())
	{
		return TitanFit_None;
	}
	char scope[16], text[QUEST_DESC_LEN + 32];
	GroupMenu_Scope(slot, scope, sizeof(scope));
	FormatEx(text, sizeof(text), "%s|%s|Group", g_Group[slot].description, scope);
	return TitanSearch_Fit(text, typed);
}

static void Search_Draw(int client, const int[] hits, int count)
{
	char typed[80], path[112], subtitle[32], text[128], info[QUEST_ID_LEN];
	TitanMenu_Fit(typed, sizeof(typed), s_sTyped[client], 18);
	FormatEx(path, sizeof(path), "Contracts -> %s", typed);
	FormatEx(subtitle, sizeof(subtitle), "%d contract%s", count, count == 1 ? "" : "s");
	Menu menu = new Menu(Search_Handler, MenuAction_Select | MenuAction_Cancel | MenuAction_End);
	TitanMenu_SetTitle(menu, path, subtitle);
	for (int i = 0; i < count; i++)
	{
		if (hits[i] < QUESTS_MAX)
		{
			int index = Quest_Index(client, hits[i]);
			Menu_QuestLine(index, text, sizeof(text));
			strcopy(info, sizeof(info), g_Quest[index].id); // not its slot: they move up (#4291)
		}
		else
		{
			GroupMenu_Line(client, hits[i] - QUESTS_MAX, text, sizeof(text));
			FormatEx(info, sizeof(info), "#%d", hits[i] - QUESTS_MAX);
		}
		menu.AddItem(info, text);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, Menu_FirstRow(menu, s_iHitsFirst[client]), MENU_TIME_FOREVER);
}

static void Search_OpenRow(int client, int row)
{
	if (row < QUESTS_MAX)
	{
		Menu_ShowActions(client, row);
	}
	else
	{
		GroupMenu_Open(client, row - QUESTS_MAX);
	}
}

public int Search_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		s_iHitsFirst[client] = menu.Selection;
		char info[QUEST_ID_LEN];
		menu.GetItem(item, info, sizeof(info));
		if (info[0] == '#')
		{
			GroupMenu_Open(client, StringToInt(info[1]));
		}
		else
		{
			Menu_OpenQuest(client, info);
		}
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Menu_ShowQuests(client);
	}
	return 0;
}
