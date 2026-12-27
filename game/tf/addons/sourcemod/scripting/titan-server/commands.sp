// titan-server: in-game command reference `!commands` (legacy
// titan/command/function.sp). Categories and commands come from
// `GET /server/commands` (website `ServerCommand`, cached 1 h so the menu
// works while degraded); a category's pages are fetched in sequence and shown
// as one menu. Selecting a command prints its description.
//
// `!commands <words>` (#1338) searches the same `ServerCommand` rows through
// `GET /server/commands?q=`: every word (case-insensitive, in any order) must
// appear in the command, its aliases or its description, the matching and
// order of the site's titan.tf/commands search, and the hits show in the same
// list menu (Back opens the full grouped menu). No hit: one chat line.
//
// Back from the categories goes to the menu that opened them (#1915): a menu of
// another plugin runs `sm_commands from:sm_help`, a bare `sm_commands` from a
// menu is the one of !today, and a typed !commands has no Back.

#include <titan/menu>

#define COMMANDS_CACHE_SECONDS 3600
/** Served locally while this young (titan-api freshSeconds): no round trip. */
#define COMMANDS_FRESH_SECONDS 600
/** Longest search kept (the API's `q` limit). */
#define COMMANDS_QUERY_LEN 65
#define COMMANDS_TEXT_LEN 512   // a description of 240 characters and the other names
/** `sm_commands from:<command>`: the menu that Back returns to. */
#define COMMANDS_FROM "from:"

enum struct CommandsView
{
	int userId;
	int serial;
	int page;
	bool search;             // a `!commands <words>` result, not a category
	bool failed;             // a page did not load
	char category[64];
	char query[COMMANDS_QUERY_LEN];
	ArrayList labels;        // "<command>\nAlias: <alias>\n \n"
	ArrayList descriptions;  // description per label
}

CommandsView g_CommandsView[MAXPLAYERS + 1];
int g_iCommandsPosition[MAXPLAYERS + 1];
static int s_CommandsCategory[MAXPLAYERS + 1];    // first item of the page of the categories
static char s_CommandsFrom[MAXPLAYERS + 1][32];   // command of the menu that opened !commands, "" when typed
int g_iCommandsSerial; // pages of an older load are dropped

void Commands_Init()
{
	RegConsoleCmd("sm_cmd", Command_CommandsMenu, "Open the command reference.");
	RegConsoleCmd("sm_cmds", Command_CommandsMenu, "Open the command reference.");
	RegConsoleCmd("sm_command", Command_CommandsMenu, "Open the command reference.");
	RegConsoleCmd("sm_commands", Command_CommandsMenu, "Open the command reference, or search it: !commands <words>.");
}

static void Commands_ResetView(int client)
{
	delete g_CommandsView[client].labels;
	delete g_CommandsView[client].descriptions;
	CommandsView fresh;
	g_CommandsView[client] = fresh;
}

/** The search words of a command line, trimmed and lower-case ("" for none). */
static void Commands_ReadQuery(int args, char[] query, int maxlen)
{
	query[0] = '\0';
	if (args < 1)
	{
		return;
	}
	GetCmdArgString(query, maxlen);
	StripQuotes(query);
	TrimString(query);
	for (int i = 0; query[i] != '\0'; i++)
	{
		query[i] = CharToLower(query[i]);
	}
}

/** "/commands?q=<words>" for the web fallback (letters and digits kept, the rest percent-encoded). */
static void Commands_WebPath(const char[] query, char[] path, int maxlen)
{
	strcopy(path, maxlen, "/commands");
	if (query[0] == '\0')
	{
		return;
	}
	StrCat(path, maxlen, "?q=");
	char piece[4];
	for (int i = 0; query[i] != '\0'; i++)
	{
		int c = query[i] & 0xFF;
		if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-' || c == '_' || c == '.')
		{
			FormatEx(piece, sizeof(piece), "%c", c);
		}
		else if (c == ' ')
		{
			strcopy(piece, sizeof(piece), "+");
		}
		else
		{
			FormatEx(piece, sizeof(piece), "%%%02X", c);
		}
		StrCat(path, maxlen, piece);
	}
}

public Action Command_CommandsMenu(int client, int args)
{
	if (!Server_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char query[COMMANDS_QUERY_LEN];
	Commands_ReadQuery(args, query, sizeof(query));
	Commands_ReadFrom(client, query);
	s_CommandsCategory[client] = 0;
	Commands_Open(client, query);
	return Plugin_Handled;
}

/** Where Back goes: takes "from:<command>" out of `query`. Only a menu can name one, typed text is a search. */
static void Commands_ReadFrom(int client, char[] query)
{
	s_CommandsFrom[client][0] = '\0';
	if (GetCmdReplySource() == SM_REPLY_TO_CHAT)
	{
		return;
	}
	int skip = strlen(COMMANDS_FROM);
	if (strncmp(query, COMMANDS_FROM, skip) != 0)
	{
		strcopy(s_CommandsFrom[client], sizeof(s_CommandsFrom[]), "sm_today");
		return;
	}
	if (StrEqual(query[skip], "sm_help") || StrEqual(query[skip], "sm_today"))
	{
		strcopy(s_CommandsFrom[client], sizeof(s_CommandsFrom[]), query[skip]);
	}
	query[0] = '\0';
}

/** The categories, or the result of a search. */
static void Commands_Open(int client, const char[] query)
{
	if (!g_bApi)
	{
		char path[256];
		Commands_WebPath(query, path, sizeof(path));
		Server_OpenWeb(client, path);
		return;
	}
	if (query[0] != '\0')
	{
		g_iCommandsPosition[client] = 0;
		Commands_Search(client, query);
		return;
	}
	Commands_LoadCategories(client, 0);
}

static void Commands_LoadCategories(int client, any data)
{
	Titan_ShowLoading(client, "Loading commands");
	Titan_LoadingRetry(client, Commands_LoadCategories);
	TitanAPI_Get("/server/commands", null, Commands_OnCategories, GetClientUserId(client), COMMANDS_CACHE_SECONDS, 0, COMMANDS_FRESH_SECONDS);
}

public void Commands_OnCategories(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !Titan_HideLoading(client))
	{
		return;
	}
	if (httpStatus != 200 || body == null)
	{
		Titan_LoadingFailed(client, "The commands did not load.\ntitan.tf/commands has the full list.");
		return;
	}
	Menu menu = new Menu(Commands_CategoriesHandler, MENU_ACTIONS_DEFAULT);
	TitanMenu_SetTitle(menu, "Commands"); // shared header (include/titan/menu.inc, #906)
	menu.AddItem("#web", "Web UI: Commands");
	JSONArray categories = view_as<JSONArray>(view_as<JSONObject>(body).Get("categories"));
	if (categories != null)
	{
		char name[64];
		for (int i = 0; i < categories.Length; i++)
		{
			if (categories.GetString(i, name, sizeof(name)) && name[0] != '\0')
			{
				menu.AddItem(name, name);
			}
		}
		delete categories;
	}
	menu.ExitBackButton = s_CommandsFrom[client][0] != '\0';
	menu.DisplayAt(client, s_CommandsCategory[client], MENU_TIME_FOREVER);
}

public int Commands_CategoriesHandler(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char category[64];
			menu.GetItem(item, category, sizeof(category));
			s_CommandsCategory[client] = menu.Selection;
			if (StrEqual(category, "#web"))
			{
				Server_OpenWeb(client, "/commands");
				Commands_Open(client, "");
				return 0;
			}
			g_iCommandsPosition[client] = 0;
			Commands_Load(client, category);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				FakeClientCommand(client, "%s", s_CommandsFrom[client]);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

static void Commands_Begin(int client)
{
	g_CommandsView[client].userId = GetClientUserId(client);
	g_CommandsView[client].serial = ++g_iCommandsSerial;
	g_CommandsView[client].page = 1;
	g_CommandsView[client].labels = new ArrayList(ByteCountToCells(448));
	g_CommandsView[client].descriptions = new ArrayList(ByteCountToCells(COMMANDS_TEXT_LEN));
	Titan_ShowLoading(client, "Loading commands");
	Titan_LoadingRetry(client, Commands_Retry);
	Commands_FetchPage(client);
}

/** Ask for the same category or search again (copies: the view is reset first). */
static void Commands_Retry(int client, any data)
{
	char text[COMMANDS_QUERY_LEN];
	bool search = g_CommandsView[client].search;
	strcopy(text, sizeof(text), search ? g_CommandsView[client].query : g_CommandsView[client].category);
	if (search)
	{
		Commands_Search(client, text);
	}
	else
	{
		Commands_Load(client, text);
	}
}

static void Commands_Load(int client, const char[] category)
{
	Commands_ResetView(client);
	strcopy(g_CommandsView[client].category, sizeof(CommandsView::category), category);
	Commands_Begin(client);
}

static void Commands_Search(int client, const char[] query)
{
	Commands_ResetView(client);
	g_CommandsView[client].search = true;
	strcopy(g_CommandsView[client].query, sizeof(CommandsView::query), query);
	Commands_Begin(client);
}

static void Commands_FetchPage(int client)
{
	char page[8];
	IntToString(g_CommandsView[client].page, page, sizeof(page));
	StringMap query = new StringMap();
	if (g_CommandsView[client].search)
	{
		query.SetString("q", g_CommandsView[client].query);
	}
	else
	{
		query.SetString("category", g_CommandsView[client].category);
	}
	query.SetString("page", page);
	DataPack pack = new DataPack();
	pack.WriteCell(g_CommandsView[client].userId);
	pack.WriteCell(g_CommandsView[client].serial);
	// A search is cached for its fresh window only: player words, not a fixed list.
	int cacheSeconds = g_CommandsView[client].search ? COMMANDS_FRESH_SECONDS : COMMANDS_CACHE_SECONDS;
	TitanAPI_Get("/server/commands", query, Commands_OnPage, pack, cacheSeconds, 0, COMMANDS_FRESH_SECONDS);
	delete query;
}

public void Commands_OnPage(int httpStatus, JSON body, const char[] error, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int userId = pack.ReadCell();
	int serial = pack.ReadCell();
	delete pack;
	int client = GetClientOfUserId(userId);
	if (client == 0 || g_CommandsView[client].userId != userId || g_CommandsView[client].serial != serial || g_CommandsView[client].labels == null)
	{
		return;
	}
	int pages = 1;
	if (httpStatus == 200 && body != null)
	{
		JSONObject obj = view_as<JSONObject>(body);
		pages = obj.GetInt("pages");
		JSONArray items = view_as<JSONArray>(obj.Get("items"));
		if (items != null)
		{
			char command[128], alias[256], description[256], label[COMMANDS_TEXT_LEN];
			for (int i = 0; i < items.Length; i++)
			{
				JSONObject row = view_as<JSONObject>(items.Get(i));
				if (row == null)
				{
					continue;
				}
				command[0] = alias[0] = description[0] = '\0';
				row.GetString("command", command, sizeof(command));
				row.GetString("alias", alias, sizeof(alias));
				row.GetString("description", description, sizeof(description));
				delete row;
				TitanAPI_SanitizeRemoteText(command, sizeof(command));
				TitanAPI_SanitizeRemoteText(alias, sizeof(alias));
				TitanAPI_SanitizeRemoteText(description, sizeof(description));
				g_CommandsView[client].labels.PushString(command);
				// The other names of the command go with its description in chat (#1704).
				FormatEx(label, sizeof(label), alias[0] == '\0' ? "%s" : "%s Also: %s", description, alias);
				g_CommandsView[client].descriptions.PushString(label);
			}
			delete items;
		}
	}
	else
	{
		g_CommandsView[client].failed = true;
	}
	if (g_CommandsView[client].page < pages && g_CommandsView[client].page < 50)
	{
		g_CommandsView[client].page++;
		Commands_FetchPage(client);
		return;
	}
	if (Titan_HideLoading(client))
	{
		Commands_Show(client);
	}
}

static void Commands_Show(int client)
{
	int count = g_CommandsView[client].labels.Length;
	bool search = g_CommandsView[client].search;
	if (count == 0 && g_CommandsView[client].failed)
	{
		Titan_LoadingFailed(client, "The commands did not load.\ntitan.tf/commands has the full list.");
		return;
	}
	if (search && count == 0)
	{
		PrintToChat(client, "%sNo commands match %s. Type !commands for the full list.", TITAN_CHAT_TAG, g_CommandsView[client].query);
		return;
	}
	Menu menu = new Menu(Commands_ListHandler, MENU_ACTIONS_DEFAULT);
	if (search)
	{
		Titan_MenuTitle(menu, "Commands -> Search\n\"%s\": %d %s", g_CommandsView[client].query, count, count == 1 ? "match" : "matches");
	}
	else
	{
		Titan_MenuTitle(menu, "Commands -> %s", g_CommandsView[client].category);
	}
	char label[448], index[8];
	for (int i = 0; i < count; i++)
	{
		g_CommandsView[client].labels.GetString(i, label, sizeof(label));
		IntToString(i, index, sizeof(index));
		menu.AddItem(index, label);
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No commands in this category.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, g_iCommandsPosition[client], MENU_TIME_FOREVER);
}

public int Commands_ListHandler(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char index[8], description[COMMANDS_TEXT_LEN];
			menu.GetItem(item, index, sizeof(index));
			int i = StringToInt(index);
			if (g_CommandsView[client].descriptions != null && i >= 0 && i < g_CommandsView[client].descriptions.Length)
			{
				g_CommandsView[client].descriptions.GetString(i, description, sizeof(description));
				Titan_PrintPlain(client, "\x07C8CBC2Command Description: \x07FFFFFF%s", description);
			}
			g_iCommandsPosition[client] = menu.Selection;
			Commands_Show(client);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Commands_Open(client, "");
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

void Commands_OnClientDisconnect(int client)
{
	Commands_ResetView(client);
	g_iCommandsPosition[client] = 0;
	s_CommandsCategory[client] = 0;
	s_CommandsFrom[client][0] = '\0';
}
