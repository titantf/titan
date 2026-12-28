// "!challenges <text>" (titantf/titan#1915): the campaign contracts whose name,
// pack or category fits what the player typed, from the slots in memory. One hit
// opens its page, several show a list with only those, none says so and opens
// the normal menu. Back from a contract opened from that list returns to it.

/** What the player typed, "" while they look at the normal menus. */
static char s_sTyped[MAXPLAYERS + 1][TITAN_SEARCH_LEN];

void Search_Reset(int client)
{
	s_sTyped[client][0] = '\0';
}

void Search_Open(int client, const char[] typed)
{
	strcopy(s_sTyped[client], sizeof(s_sTyped[]), typed);
	TitanAPI_SanitizeRemoteText(s_sTyped[client], sizeof(s_sTyped[]));
	int hits[CHALLENGES_MAX];
	int count = Search_Find(client, hits);
	if (count > 1)
	{
		Search_Draw(client, hits, count);
		return;
	}
	if (count == 1)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(hits[0], slot, sizeof(slot));
		Menus_Actions(client, slot.id);
		return;
	}
	if (Cache_Count(client) == 0)
	{
		Titan_PrintToChat(client, "You have no campaign contracts to search yet.");
	}
	else
	{
		Titan_PrintToChat(client, "You have no campaign contract like \"%s\". These are all of them.", s_sTyped[client]);
	}
	Menus_Main(client);
}

/** The hits again, on the page the player was on; the main page when nothing fits any more. */
void Search_Back(int client)
{
	int hits[CHALLENGES_MAX];
	int count = Search_Find(client, hits);
	if (count == 0)
	{
		Menus_Main(client);
		return;
	}
	Search_Draw(client, hits, count);
}

/** The slots that fit, the best first; "headshots" also finds "Headshot". */
static int Search_Find(int client, int hits[CHALLENGES_MAX])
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

static int Search_Collect(int client, const char[] typed, int hits[CHALLENGES_MAX])
{
	int fits[CHALLENGES_MAX];
	int total = Cache_Count(client);
	if (total > CHALLENGES_MAX)
	{
		total = CHALLENGES_MAX;
	}
	char set[128], category[128], text[336];
	for (int i = 0; i < total; i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		Cache_CatalogName(slot.setId, slot.setName, set, sizeof(set));
		Cache_CatalogName(slot.categoryId, "", category, sizeof(category));
		FormatEx(text, sizeof(text), "%s|%s|%s", slot.name, set, category);
		fits[i] = TitanSearch_Fit(text, typed);
	}
	int count = 0;
	for (int fit = TitanFit_Word; fit > TitanFit_None; fit--)
	{
		for (int i = 0; i < total; i++)
		{
			if (fits[i] == fit)
			{
				hits[count++] = i;
			}
		}
	}
	return count;
}

static void Search_Draw(int client, const int[] hits, int count)
{
	g_iView[client] = CHALLENGES_VIEW_SEARCH;
	char path[96], about[32], line[128];
	Menus_Path(s_sTyped[client], path, sizeof(path));
	FormatEx(about, sizeof(about), "%d contract%s", count, count == 1 ? "" : "s");
	Menu menu = new Menu(Search_Handler);
	TitanMenu_SetTitle(menu, path, about);
	for (int i = 0; i < count; i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(hits[i], slot, sizeof(slot));
		Challenges_FormatLine(client, slot, line, sizeof(line), true);
		menu.AddItem(slot.id, line);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, Menus_FirstRow(client, CHALLENGES_VIEW_SEARCH, menu), MENU_TIME_FOREVER);
}

public int Search_Handler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		g_iViewFirst[client][CHALLENGES_VIEW_SEARCH] = menu.Selection;
		char id[32];
		menu.GetItem(param, id, sizeof(id));
		Menus_Actions(client, id);
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Menus_Main(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}
