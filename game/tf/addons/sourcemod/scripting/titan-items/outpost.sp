// titan-items: the Outpost of titan.tf in game (#1379). `!outpost` lists the
// open trade listings, titan and TF2 items, newest or bumped first, five to a
// page: GET /outpost (services/game/outpost). A page is one read whatever the
// length of the list; the way back uses the cursors of the pages already seen.
// Picking a listing opens its details (outpost_details.sp).

#define OUTPOST_ROWS 5
/** "titan/<24 hex>" or "tf2/<24 hex>": the end of a listing's path. */
#define OUTPOST_REF_LEN 32
#define OUTPOST_CURSOR_LEN 128
/** Room for a Has or Wants text of the API at any width. */
#define OUTPOST_TEXT_LEN 256
/** The Has text: one menu line next to its key. Wants gets 60% of it. */
#define OUTPOST_WIDTH "32"
#define OUTPOST_WIDTH_BYTES 33
#define OUTPOST_NAME_BYTES 12
#define OUTPOST_KEY_FILTER 6
/** A page somebody just read is shown again without a round trip. */
#define OUTPOST_FRESH_SECONDS 15

enum OutpostFilter
{
	Outpost_All = 0,
	Outpost_Titan,
	Outpost_Tf2,
	Outpost_Mine,
	Outpost_Here
}

static const char g_sOutpostFilters[][] =
{
	"All listings",
	"titan.tf items",
	"TF2 items",
	"My listings",
	"Players on this server"
};

enum struct OutpostState
{
	OutpostFilter filter;
	int page;       // on screen, from 0
	bool next;      // there is a page after it
	int rows;
	float since;    // when the page was asked for (titan-perf)
}

static OutpostState g_Outpost[MAXPLAYERS + 1];
static char g_sOutpostRows[MAXPLAYERS + 1][OUTPOST_ROWS][OUTPOST_REF_LEN];
/** Where each page seen so far starts; "" for the first. */
static ArrayList g_hOutpostCursors[MAXPLAYERS + 1];

void Outpost_Init()
{
	RegConsoleCmd("sm_outpost", Command_Outpost, "Browse the trade listings of the Outpost");
}

void Outpost_OnClientDisconnect(int client)
{
	delete g_hOutpostCursors[client];
	OutpostState fresh;
	g_Outpost[client] = fresh;
}

public Action Command_Outpost(int client, int args)
{
	if (Items_IsHuman(client))
	{
		Outpost_Browse(client, Outpost_All);
	}
	return Plugin_Handled;
}

/** The first page under `filter`. */
static void Outpost_Browse(int client, OutpostFilter filter)
{
	g_Outpost[client].filter = filter;
	delete g_hOutpostCursors[client];
	Outpost_Load(client, 0);
}

/** The page the player left for a listing's details. */
void Outpost_Return(int client)
{
	Outpost_Load(client, g_Outpost[client].page);
}

/** "titan/<id>" of a listing in an answer. */
void Outpost_Ref(JSONObject listing, char[] out, int maxlen)
{
	char kind[8], id[OUTPOST_REF_LEN];
	listing.GetString("kind", kind, sizeof(kind));
	listing.GetString("id", id, sizeof(id));
	Format(out, maxlen, "%s/%s", kind, id);
}

/** Text of the website on one menu line, at most `bytes` bytes and never half a character. */
void Outpost_Clean(char[] text, int maxlen, int bytes)
{
	TitanAPI_SanitizeRemoteText(text, maxlen);
	Titan_OneLine(text);
	int end = 0;
	while (text[end] != '\0')
	{
		int next = end + Titan_WrapCharBytes(text, end);
		if (next > bytes)
		{
			text[end] = '\0';
			return;
		}
		end = next;
	}
}

static void Outpost_Load(int client, int page)
{
	if (!g_bApi)
	{
		Items_Unavailable(client);
		return;
	}
	if (g_hOutpostCursors[client] == null)
	{
		g_hOutpostCursors[client] = new ArrayList(ByteCountToCells(OUTPOST_CURSOR_LEN));
		g_hOutpostCursors[client].PushString("");
	}
	if (page < 0 || page >= g_hOutpostCursors[client].Length)
	{
		page = 0;
	}
	char steamId[24];
	if (g_Outpost[client].filter == Outpost_Mine && !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Items_Unavailable(client);
		return;
	}
	g_Outpost[client].page = page;
	g_Outpost[client].since = GetEngineTime();
	Items_Loading(client);
	StringMap query = new StringMap();
	query.SetString("width", OUTPOST_WIDTH);
	switch (g_Outpost[client].filter)
	{
		case Outpost_Titan: query.SetString("kind", "titan");
		case Outpost_Tf2: query.SetString("kind", "tf2");
		case Outpost_Mine: query.SetString("trader", steamId);
		case Outpost_Here: query.SetString("here", "1");
	}
	char cursor[OUTPOST_CURSOR_LEN];
	g_hOutpostCursors[client].GetString(page, cursor, sizeof(cursor));
	if (cursor[0] != '\0')
	{
		query.SetString("cursor", cursor);
	}
	TitanAPI_Get("/outpost", query, Outpost_OnPage, Items_RequestData(client), OUTPOST_FRESH_SECONDS, 0, OUTPOST_FRESH_SECONDS);
	delete query;
}

public void Outpost_OnPage(int status, JSON body, const char[] error, any data)
{
	int client = Items_RequestClient(data);
	if (client == 0 || !Titan_HideLoading(client))
	{
		return;
	}
	if (status != 200 || body == null || g_hOutpostCursors[client] == null)
	{
		Items_Unavailable(client);
		return;
	}
	TitanPerf_Log("outpost", "api", g_Outpost[client].since);
	Outpost_Panel(client, view_as<JSONObject>(body));
}

static void Outpost_Panel(int client, JSONObject body)
{
	int page = g_Outpost[client].page;
	char cursor[OUTPOST_CURSOR_LEN];
	g_Outpost[client].next = !body.IsNull("nextCursor") && body.GetString("nextCursor", cursor, sizeof(cursor));
	g_hOutpostCursors[client].Resize(page + 1);
	if (g_Outpost[client].next)
	{
		g_hOutpostCursors[client].PushString(cursor);
	}

	char title[96], path[64], counter[16];
	Format(path, sizeof(path), "Outpost -> %s", g_sOutpostFilters[view_as<int>(g_Outpost[client].filter)]);
	Format(counter, sizeof(counter), "Page %d", page + 1);
	TitanMenu_Header(title, sizeof(title), path, page > 0 || g_Outpost[client].next ? counter : "");
	Panel panel = new Panel();
	Titan_PanelTitle(panel, title);

	JSONArray rows = view_as<JSONArray>(body.Get("items"));
	int count = rows == null ? 0 : rows.Length;
	if (count > OUTPOST_ROWS)
	{
		count = OUTPOST_ROWS;
	}
	g_Outpost[client].rows = count;
	char line[160];
	for (int i = 0; i < count; i++)
	{
		JSONObject row = view_as<JSONObject>(rows.Get(i));
		Outpost_Ref(row, g_sOutpostRows[client][i], OUTPOST_REF_LEN);
		Outpost_Row(row, line, sizeof(line));
		delete row;
		panel.CurrentKey = i + 1;
		panel.DrawItem(line);
	}
	delete rows;
	if (count == 0)
	{
		Outpost_EmptyText(client, line, sizeof(line));
		panel.DrawText(line);
	}
	panel.CurrentKey = OUTPOST_KEY_FILTER;
	panel.DrawItem("Filter");
	TitanMenu_PageEnd(panel, page > 0 || CommandExists("sm_today"), g_Outpost[client].next);
	panel.Send(client, Outpost_PanelHandler, MENU_TIME_FOREVER);
	delete panel;
}

/** "<has>" over "<trader> wants <wants>": five of these fit in TF2's 511 bytes. */
static void Outpost_Row(JSONObject row, char[] out, int maxlen)
{
	char has[OUTPOST_TEXT_LEN], wants[OUTPOST_TEXT_LEN], name[MAX_NAME_LENGTH * 2];
	row.GetString("has", has, sizeof(has));
	row.GetString("wants", wants, sizeof(wants));
	JSONObject trader = view_as<JSONObject>(row.Get("trader"));
	if (trader != null)
	{
		trader.GetString("name", name, sizeof(name));
		delete trader;
	}
	Outpost_Clean(has, sizeof(has), OUTPOST_WIDTH_BYTES);
	Outpost_Clean(wants, sizeof(wants), OUTPOST_WIDTH_BYTES);
	Outpost_Clean(name, sizeof(name), OUTPOST_NAME_BYTES);
	Format(out, maxlen, "%s\n  %s wants %s", has, name, wants);
}

static void Outpost_EmptyText(int client, char[] out, int maxlen)
{
	if (g_Outpost[client].next)
	{
		strcopy(out, maxlen, "These listings were just sold.\nSee the next page.");
		return;
	}
	switch (g_Outpost[client].filter)
	{
		case Outpost_Mine: strcopy(out, maxlen, "You have no open listing.\nPost one on titan.tf/market.");
		case Outpost_Here: strcopy(out, maxlen, "Nobody on this server\nhas an open listing.");
		default: strcopy(out, maxlen, "There are no open listings.");
	}
}

public int Outpost_PanelHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Items_IsHuman(client))
	{
		return 0;
	}
	if (key >= 1 && key <= g_Outpost[client].rows)
	{
		OutpostDetails_Open(client, g_sOutpostRows[client][key - 1]);
	}
	else if (key == OUTPOST_KEY_FILTER)
	{
		Outpost_FilterMenu(client);
	}
	else if (key == TITAN_MENU_KEY_NEXT && g_Outpost[client].next)
	{
		Outpost_Load(client, g_Outpost[client].page + 1);
	}
	else if (key == TITAN_MENU_KEY_BACK)
	{
		if (g_Outpost[client].page > 0)
		{
			Outpost_Load(client, g_Outpost[client].page - 1);
		}
		else if (CommandExists("sm_today"))
		{
			FakeClientCommand(client, "sm_today");
		}
	}
	return 0;
}

static void Outpost_FilterMenu(int client)
{
	Menu menu = new Menu(Outpost_FilterHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	TitanMenu_SetTitle(menu, "Outpost -> Filter");
	for (int i = 0; i < sizeof(g_sOutpostFilters); i++)
	{
		menu.AddItem("", g_sOutpostFilters[i]);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Outpost_FilterHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Items_IsHuman(client))
	{
		Outpost_Return(client);
	}
	else if (action == MenuAction_Select && Items_IsHuman(client))
	{
		Outpost_Browse(client, view_as<OutpostFilter>(item));
	}
	return 0;
}
