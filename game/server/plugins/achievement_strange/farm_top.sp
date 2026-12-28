// The top 10 of `!farmshop` (titantf/titan#1950): who killed our own target most often, from GET /farm/targets/top.
// Only a number to compare: it pays nothing.

#define FARM_TOP_CACHE 60  // seconds an answer is used again
#define FARM_TOP_TITLE 420 // bytes: SourceMod caps a whole menu at 512
#define FARM_TOP_NAME  18  // characters of a name

static float s_fAskedAt[MAXPLAYERS + 1];

void FarmTop_Open(int client)
{
	if (!FarmShop_Online())
	{
		Titan_PrintToChat(client, "The top 10 is not there right now. Try again in a moment.");
		return;
	}
	s_fAskedAt[client] = GetEngineTime();
	StringMap query = new StringMap();
	TitanAPI_Get("/farm/targets/top", query, FarmTop_OnRead, GetClientUserId(client), FARM_TOP_CACHE);
	delete query;
}

public void FarmTop_OnRead(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !IsClientInGame(client))
	{
		return;
	}
	if (httpStatus != 200 || body == null)
	{
		Titan_PrintToChat(client, "The top 10 did not load. Try again in a moment.");
		return;
	}
	if (GetEngineTime() - s_fAskedAt[client] > FARM_LATE) // no menu over a fight (#4035); the answer is kept for a minute
	{
		Titan_PrintToChat(client, "The top 10 is ready. Open it again in !farmshop.");
		return;
	}
	char title[FARM_TOP_TITLE], line[128], name[MAX_NAME_LENGTH], fitted[MAX_NAME_LENGTH], number[16];
	Titan_FormatNumber(g_Farm[client].killsAll, number, sizeof(number));
	Format(title, sizeof(title), "Farm Shop -> Top 10\nKills of our own target\nYou: %s", number);
	JSONArray items = view_as<JSONArray>(view_as<JSONObject>(body).Get("items"));
	int count = items == null ? 0 : items.Length;
	for (int i = 0; i < count; i++)
	{
		JSONObject row = view_as<JSONObject>(items.Get(i));
		row.GetString("name", name, sizeof(name));
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		TitanMenu_Fit(fitted, sizeof(fitted), name, FARM_TOP_NAME);
		Titan_FormatNumber(row.GetInt("kills"), number, sizeof(number));
		delete row;
		Format(line, sizeof(line), "\n#%d %s  %s", i + 1, fitted, number);
		if (strlen(title) + strlen(line) >= sizeof(title))
		{
			break; // names with many long characters: a shorter list, not a cut one
		}
		StrCat(title, sizeof(title), line);
	}
	delete items;
	if (count == 0)
	{
		StrCat(title, sizeof(title), "\nNobody yet");
	}
	Menu menu = new Menu(MenuHandler_FarmTop);
	Titan_MenuTitle(menu, "%s", title);
	menu.AddItem("shop", "Back to the shop");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int MenuHandler_FarmTop(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select && IsIdleServer())
	{
		FarmShop_Menu(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}
