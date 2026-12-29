// titan-hop: `!hop` / `!servers` / `!serverhop` menus. Every step asks the
// shared list first (cache.sp refreshes it when it is older than
// HOP_REFRESH_SECONDS), then draws from it:
//   top        Recommended, By region, By mode, Favourites (when allowed), Who wants to
//              play what (titan-players/party_wants.sp, #2202), partner rows
//              (partners.sp: Renown for MvM, also listed under By mode > its mode)
//   lists      "[HK] name · map · players/slots" with (you're here) / (full) /
//              (Titan+ only) / (password) marks (globals.sp Hop_RowText); the current, full and
//              offline servers cannot be picked. Recommended starts with the
//              player's own server, then nearest region first (nearest.sp), and has
//              (Titan+ only) servers only for those who get in there (#4819);
//              By mode is sorted nearest first too (titantf/titan#957)
//   search     `!hop <text>`: the servers whose name, map, mode or region fits;
//              one hit opens its confirm panel at once (#1915)
//   confirm    map, players, region (and the password note), Join / Back (confirm.sp)
// Back from a confirm panel or a group opens the page of the list it came from.

enum HopView
{
	HopView_Top = 0,
	HopView_Recommended,
	HopView_Regions,
	HopView_Region,
	HopView_Modes,
	HopView_Mode,
	HopView_Favorites,
	HopView_Search
}

static HopView s_View[MAXPLAYERS + 1];
static char s_sViewKey[MAXPLAYERS + 1][64];
/** The search was just typed: its only hit opens at once. */
static bool s_bTyped[MAXPLAYERS + 1];
/** First row of the page of the current list, and of the region or mode list above it. */
static int s_iFirst[MAXPLAYERS + 1];
static int s_iGroupFirst[MAXPLAYERS + 1];

void Menu_Init()
{
	RegConsoleCmd("sm_hop", Command_Hop, "Join another Titan server, or find one by name, map, mode or region: sm_hop [name]");
	RegConsoleCmd("sm_servers", Command_Hop, "Join another Titan server, or find one by name, map, mode or region: sm_hop [name]");
	RegConsoleCmd("sm_server", Command_Hop, "Join another Titan server, or find one by name, map, mode or region: sm_hop [name]");
	RegConsoleCmd("sm_serverhop", Command_Hop, "Join another Titan server, or find one by name, map, mode or region: sm_hop [name]");
}

void Menu_ResetClient(int client)
{
	s_View[client] = HopView_Top;
	s_sViewKey[client][0] = '\0';
	s_bTyped[client] = false;
	s_iFirst[client] = 0;
	s_iGroupFirst[client] = 0;
	Confirm_ResetClient(client);
}

public Action Command_Hop(int client, int args)
{
	if (!Hop_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char typed[TITAN_SEARCH_LEN];
	GetCmdArgString(typed, sizeof(typed));
	StripQuotes(typed);
	TrimString(typed);
	s_bTyped[client] = typed[0] != '\0';
	Menu_Show(client, s_bTyped[client] ? HopView_Search : HopView_Top, typed);
	return Plugin_Handled;
}

/** Show a view once the shared list is fresh enough, from the page with row `first`. */
static void Menu_Show(int client, HopView view, const char[] key, int first = 0)
{
	s_View[client] = view;
	s_iFirst[client] = first;
	strcopy(s_sViewKey[client], sizeof(s_sViewKey[]), key);
	Cache_Request(client);
}

/** cache.sp: the list this player waited for is ready (or unusable). */
void Menu_OnList(int client, bool usable)
{
	if (!Titan_HideLoading(client))
	{
		return; // cancelled, or another menu is open by now
	}
	if (!usable)
	{
		Titan_LoadingFailed(client, "The server list did not load.\nIt is also on titan.tf/servers.");
		return;
	}
	switch (s_View[client])
	{
		case HopView_Recommended, HopView_Region, HopView_Mode: Menu_ShowServers(client);
		case HopView_Regions: Menu_ShowGroups(client, g_Regions, "By region");
		case HopView_Modes: Menu_ShowGroups(client, g_Modes, "By mode");
		case HopView_Favorites: Favorites_Open(client);
		case HopView_Search: Menu_ShowFound(client);
		default: Menu_ShowTop(client);
	}
}

/** Show a list from the page it was left on; from the start when it got shorter since. */
static void Menu_DisplayPage(Menu menu, int client)
{
	if (s_iFirst[client] >= menu.ItemCount)
	{
		s_iFirst[client] = 0;
	}
	menu.DisplayAt(client, s_iFirst[client], MENU_TIME_FOREVER);
}

void Menu_ShowTop(int client)
{
	s_View[client] = HopView_Top;
	int servers, players;
	Cache_Totals(servers, players);
	Menu menu = new Menu(Menu_TopHandler);
	Titan_MenuTitle(menu, "Titan Servers\n%d %s online, %d %s\n ", servers, servers == 1 ? "server" : "servers",
		players, players == 1 ? "player" : "players");
	menu.AddItem("rec", "Recommended");
	menu.AddItem("region", "By region");
	menu.AddItem("mode", "By mode");
	if (Favorites_Allowed())
	{
		menu.AddItem("fav", "Favourites");
	}
	if (CommandExists("sm_wants"))
	{
		menu.AddItem("wants", "Who wants to play what");
	}
	Partners_AddRows(menu, "");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_TopHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[40], key[32];
		menu.GetItem(item, info, sizeof(info));
		if (Partners_IsRow(info, key, sizeof(key)))
		{
			Partners_Confirm(client, key);
		}
		else if (StrEqual(info, "rec"))
		{
			Menu_Show(client, HopView_Recommended, "");
		}
		else if (StrEqual(info, "region"))
		{
			Menu_Show(client, HopView_Regions, "");
		}
		else if (StrEqual(info, "mode"))
		{
			Menu_Show(client, HopView_Modes, "");
		}
		else if (StrEqual(info, "fav"))
		{
			Menu_Show(client, HopView_Favorites, "");
		}
		else if (StrEqual(info, "wants"))
		{
			FakeClientCommand(client, "sm_wants");
		}
	}
	return 0;
}

/** Region or mode groups: "Name (3 servers, 40 players)", or "Name (2 players)" for a partner-only mode. */
static void Menu_ShowGroups(int client, ArrayList groups, const char[] title)
{
	Menu menu = new Menu(Menu_GroupHandler);
	Titan_MenuTitle(menu, "Titan Servers > %s\n ", title);
	HopGroup group;
	char text[128];
	for (int i = 0; i < groups.Length; i++)
	{
		groups.GetArray(i, group, sizeof(group));
		if (group.servers == 0)
		{
			Format(text, sizeof(text), "%s (%d %s)", group.name, group.players, group.players == 1 ? "player" : "players");
		}
		else
		{
			Format(text, sizeof(text), "%s (%d %s, %d %s)", group.name, group.servers, group.servers == 1 ? "server" : "servers",
				group.players, group.players == 1 ? "player" : "players");
		}
		menu.AddItem(group.key, text);
	}
	if (groups.Length == 0)
	{
		menu.AddItem("", "No servers online", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	Menu_DisplayPage(menu, client);
}

public int Menu_GroupHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Menu_Show(client, HopView_Top, "");
	}
	else if (action == MenuAction_Select)
	{
		char key[64];
		menu.GetItem(item, key, sizeof(key));
		s_iGroupFirst[client] = menu.Selection;
		Menu_Show(client, s_View[client] == HopView_Modes ? HopView_Mode : HopView_Region, key);
	}
	return 0;
}

/** True when `server` belongs in the player's current list view. */
static bool Menu_InView(int client, const HopServer server)
{
	switch (s_View[client])
	{
		case HopView_Recommended: return Hop_IsJoinableFor(client, server);
		case HopView_Region: return server.online && StrEqual(server.region, s_sViewKey[client]);
		case HopView_Mode: return server.online && Cache_HasMode(server, s_sViewKey[client]);
	}
	return false;
}

/** How well a server's name, map, modes or region fit the typed text (TitanFit_*). */
static int Menu_SearchFit(const HopServer server, const char[] typed)
{
	char text[512];
	FormatEx(text, sizeof(text), "%s|%s|%s|%s|%s|%s", server.name, server.map, server.regionName, server.region,
		server.place, server.modes);
	ReplaceString(text, sizeof(text), ";", "|"); // the modes are ";a;b;"
	return TitanSearch_Fit(text, typed);
}

/** Title of the current list view ("Recommended", a region name, a mode, the typed text). */
static void Menu_ViewTitle(int client, char[] out, int maxlen)
{
	strcopy(out, maxlen, s_sViewKey[client]);
	if (s_View[client] == HopView_Search)
	{
		TitanMenu_Fit(out, maxlen, s_sViewKey[client], 16);
		return;
	}
	if (s_View[client] == HopView_Recommended)
	{
		strcopy(out, maxlen, "Recommended");
		return;
	}
	HopGroup group;
	ArrayList groups = s_View[client] == HopView_Region ? g_Regions : g_Modes;
	for (int i = 0; i < groups.Length; i++)
	{
		groups.GetArray(i, group, sizeof(group));
		if (StrEqual(group.key, s_sViewKey[client]))
		{
			strcopy(out, maxlen, group.name);
			return;
		}
	}
}

/** Add one server row: the current, full and offline servers are shown but cannot be picked. */
static void Menu_AddServer(Menu menu, const HopServer server)
{
	char text[192];
	Hop_RowText(server, text, sizeof(text));
	bool pickable = server.online && !server.full && !server.here;
	menu.AddItem(server.id, text, pickable ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
}

/**
 * g_Servers indexes of the current view: nearest region first for Recommended
 * and By mode (rank * 1000 + index keeps the website's order inside a rank).
 * A search has the servers where a word starts with it first, then the nearest.
 */
static ArrayList Menu_ViewRows(int client)
{
	ArrayList rows = new ArrayList();
	bool nearest = s_View[client] != HopView_Region;
	HopServer server;
	for (int i = 0; i < g_Servers.Length; i++)
	{
		g_Servers.GetArray(i, server, sizeof(server));
		int later = 0;
		if (s_View[client] == HopView_Search)
		{
			int fit = server.online ? Menu_SearchFit(server, s_sViewKey[client]) : TitanFit_None;
			if (fit == TitanFit_None)
			{
				continue;
			}
			later = fit == TitanFit_Word ? 0 : 1000000;
		}
		else if (!Menu_InView(client, server))
		{
			continue;
		}
		rows.Push(later + (nearest ? Nearest_Rank(client, server.region) : 0) * 1000 + i);
	}
	rows.Sort(Sort_Ascending, Sort_Integer);
	return rows;
}

/** Recommended starts with the player's own server, shown but not pickable. */
static bool Menu_AddHere(Menu menu)
{
	HopServer server;
	for (int i = 0; i < g_Servers.Length; i++)
	{
		g_Servers.GetArray(i, server, sizeof(server));
		if (server.here && server.online)
		{
			Menu_AddServer(menu, server);
			return true;
		}
	}
	return false;
}

/** `!hop <text>`: no hit says so and opens the top, the only hit its confirm panel, more the list. */
static void Menu_ShowFound(int client)
{
	if (!s_bTyped[client])
	{
		Menu_ShowServers(client); // Back from a confirm panel
		return;
	}
	s_bTyped[client] = false;
	HopServer server;
	if (Cache_FindServer(s_sViewKey[client], server)) // the id of a server: a row of !guild (#1936)
	{
		s_View[client] = HopView_Top;
		Menu_Confirm(client, server.id);
		return;
	}
	ArrayList rows = Menu_ViewRows(client);
	int servers = rows.Length;
	int index = servers > 0 ? rows.Get(0) % 1000 : 0;
	delete rows;
	char partner[32];
	int partners = Partners_Count(s_sViewKey[client], partner, sizeof(partner));
	if (servers + partners == 0)
	{
		Titan_PrintToChat(client, "No server fits \"%s\". Try a map, a mode or a region.", s_sViewKey[client]);
		Menu_ShowTop(client);
		return;
	}
	if (servers + partners > 1)
	{
		Menu_ShowServers(client);
		return;
	}
	if (partners == 1)
	{
		s_View[client] = HopView_Top; // where Back goes
		Partners_Confirm(client, partner);
		return;
	}
	g_Servers.GetArray(index, server, sizeof(server));
	if (server.full || server.here)
	{
		Menu_ShowServers(client); // the row says why it cannot be joined
		return;
	}
	s_View[client] = HopView_Top;
	Menu_Confirm(client, server.id);
}

/** Recommended, one region, one mode or a search. */
static void Menu_ShowServers(int client)
{
	char title[64];
	Menu_ViewTitle(client, title, sizeof(title));
	Menu menu = new Menu(Menu_ServerHandler);
	Titan_MenuTitle(menu, "Titan Servers > %s\n ", title);
	bool recommended = s_View[client] == HopView_Recommended;
	int limit = recommended ? HOP_RECOMMENDED_MAX : g_Servers.Length;
	if (recommended && Menu_AddHere(menu))
	{
		limit--;
	}
	ArrayList rows = Menu_ViewRows(client);
	int shown = 0;
	HopServer server;
	for (int i = 0; i < rows.Length && shown < limit; i++)
	{
		g_Servers.GetArray(rows.Get(i) % 1000, server, sizeof(server));
		Menu_AddServer(menu, server);
		shown++;
	}
	delete rows;
	if (s_View[client] == HopView_Mode)
	{
		shown += Partners_AddRows(menu, s_sViewKey[client]);
	}
	else if (s_View[client] == HopView_Search)
	{
		shown += Partners_AddRows(menu, "", s_sViewKey[client]);
	}
	if (shown == 0)
	{
		menu.AddItem("", recommended ? "No other server has a free slot" : "No servers online",
			ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	Titan_FitMenu(menu, "server list");
	Menu_DisplayPage(menu, client);
}

/** Favourites in the player's order (newest first); offline ones are listed but cannot be picked. */
void Menu_ShowFavorites(int client)
{
	s_View[client] = HopView_Favorites;
	char ids[HOP_FAVORITES_MAX][32];
	int count = Favorites_List(client, ids, sizeof(ids), sizeof(ids[]));
	Menu menu = new Menu(Menu_ServerHandler);
	Titan_MenuTitle(menu, "Titan Servers > Favourites\n ");
	HopServer server;
	int shown = 0;
	for (int i = 0; i < count; i++)
	{
		if (Cache_FindServer(ids[i], server))
		{
			Menu_AddServer(menu, server);
			shown++;
		}
	}
	if (shown == 0)
	{
		menu.AddItem("", "No favourites yet", ITEMDRAW_DISABLED);
		menu.AddItem("", "Star servers on titan.tf/servers", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	Titan_FitMenu(menu, "favourite servers");
	Menu_DisplayPage(menu, client);
}

/** Show the player's current view again, on the same page (Back from a confirm panel). */
void Menu_Return(int client)
{
	char key[64];
	strcopy(key, sizeof(key), s_sViewKey[client]);
	Menu_Show(client, s_View[client], key, s_iFirst[client]);
}

/** Retry on the loading panel: the view the player waited for. */
void Menu_Retry(int client, any data)
{
	Menu_Return(client);
}

/** Back from a server list: a region or mode goes to its group list, the rest to the top. */
static void Menu_Back(int client)
{
	switch (s_View[client])
	{
		case HopView_Region: Menu_Show(client, HopView_Regions, "", s_iGroupFirst[client]);
		case HopView_Mode: Menu_Show(client, HopView_Modes, "", s_iGroupFirst[client]);
		default: Menu_Show(client, HopView_Top, "");
	}
}

public int Menu_ServerHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Menu_Back(client);
	}
	else if (action == MenuAction_Select)
	{
		char id[40], key[32];
		menu.GetItem(item, id, sizeof(id));
		s_iFirst[client] = menu.Selection;
		if (Partners_IsRow(id, key, sizeof(key)))
		{
			Partners_Confirm(client, key);
		}
		else
		{
			Menu_Confirm(client, id);
		}
	}
	return 0;
}
