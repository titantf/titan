// titan-hop: `!hop` / `!servers` / `!serverhop` menus. Every step asks the
// shared list first (cache.sp refreshes it when it is older than
// HOP_REFRESH_SECONDS), then draws from it:
//   top        Recommended, By region, By mode, Favourites (when allowed), partner rows
//              (partners.sp: Renown for MvM, also listed under By mode > its mode)
//   lists      name - map (players/slots) with [FULL] / [LOCKED] / [YOU ARE HERE] marks;
//              the current, full and offline servers cannot be picked
//   confirm    map, players, region (and the password note), Join / Back

enum HopView
{
	HopView_Top = 0,
	HopView_Recommended,
	HopView_Regions,
	HopView_Region,
	HopView_Modes,
	HopView_Mode,
	HopView_Favorites
}

static HopView s_View[MAXPLAYERS + 1];
static char s_sViewKey[MAXPLAYERS + 1][64];
static char s_sConfirmId[MAXPLAYERS + 1][32];

void Menu_Init()
{
	RegConsoleCmd("sm_hop", Command_Hop, "Open the server hop menu: join another Titan server.");
	RegConsoleCmd("sm_servers", Command_Hop, "Open the server hop menu: join another Titan server.");
	RegConsoleCmd("sm_serverhop", Command_Hop, "Open the server hop menu: join another Titan server.");
}

void Menu_ResetClient(int client)
{
	s_View[client] = HopView_Top;
	s_sViewKey[client][0] = '\0';
	s_sConfirmId[client][0] = '\0';
}

public Action Command_Hop(int client, int args)
{
	if (!Hop_IsHuman(client))
	{
		return Plugin_Handled;
	}
	Menu_Show(client, HopView_Top, "");
	return Plugin_Handled;
}

/** Show a view once the shared list is fresh enough. */
static void Menu_Show(int client, HopView view, const char[] key)
{
	s_View[client] = view;
	strcopy(s_sViewKey[client], sizeof(s_sViewKey[]), key);
	Cache_Request(client);
}

/** cache.sp: the list this player waited for is ready (or unusable). */
void Menu_OnList(int client, bool usable)
{
	if (!usable)
	{
		Titan_PrintToChat(client, "The server list is unavailable right now. Try again in a moment, or visit titan.tf/servers.");
		return;
	}
	switch (s_View[client])
	{
		case HopView_Recommended, HopView_Region, HopView_Mode: Menu_ShowServers(client);
		case HopView_Regions: Menu_ShowGroups(client, g_Regions, "By region");
		case HopView_Modes: Menu_ShowGroups(client, g_Modes, "By mode");
		case HopView_Favorites: Favorites_Open(client);
		default: Menu_ShowTop(client);
	}
}

void Menu_ShowTop(int client)
{
	s_View[client] = HopView_Top;
	int servers, players;
	Cache_Totals(servers, players);
	Menu menu = new Menu(Menu_TopHandler);
	menu.SetTitle("Titan Servers\n%d servers online, %d players\n ", servers, players);
	menu.AddItem("rec", "Recommended");
	menu.AddItem("region", "By region");
	menu.AddItem("mode", "By mode");
	if (Favorites_Allowed())
	{
		menu.AddItem("fav", "Favourites");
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
	}
	return 0;
}

/** Region or mode groups: "Name (3 servers, 40 players)", or "Name (2 players)" for a partner-only mode. */
static void Menu_ShowGroups(int client, ArrayList groups, const char[] title)
{
	Menu menu = new Menu(Menu_GroupHandler);
	menu.SetTitle("Titan Servers > %s\n ", title);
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
	menu.Display(client, MENU_TIME_FOREVER);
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
		Menu_Show(client, s_View[client] == HopView_Modes ? HopView_Mode : HopView_Region, key);
	}
	return 0;
}

/** True when `server` belongs in the player's current list view. */
static bool Menu_InView(int client, const HopServer server)
{
	switch (s_View[client])
	{
		case HopView_Recommended: return Hop_IsJoinable(server);
		case HopView_Region: return server.online && StrEqual(server.region, s_sViewKey[client]);
		case HopView_Mode: return server.online && Cache_HasMode(server, s_sViewKey[client]);
	}
	return false;
}

/** Title of the current list view ("Recommended", a region name, a mode). */
static void Menu_ViewTitle(int client, char[] out, int maxlen)
{
	strcopy(out, maxlen, s_sViewKey[client]);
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

/** Recommended, one region or one mode, in the list's recommendation order. */
static void Menu_ShowServers(int client)
{
	char title[64];
	Menu_ViewTitle(client, title, sizeof(title));
	Menu menu = new Menu(Menu_ServerHandler);
	menu.SetTitle("Titan Servers > %s\n ", title);
	int limit = s_View[client] == HopView_Recommended ? HOP_RECOMMENDED_MAX : g_Servers.Length;
	int shown = 0;
	HopServer server;
	for (int i = 0; i < g_Servers.Length && shown < limit; i++)
	{
		g_Servers.GetArray(i, server, sizeof(server));
		if (Menu_InView(client, server))
		{
			Menu_AddServer(menu, server);
			shown++;
		}
	}
	if (s_View[client] == HopView_Mode)
	{
		shown += Partners_AddRows(menu, s_sViewKey[client]);
	}
	if (shown == 0)
	{
		menu.AddItem("", s_View[client] == HopView_Recommended ? "No server with free slots right now" : "No servers online",
			ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

/** Favourites in the player's order (newest first); offline ones are listed but cannot be picked. */
void Menu_ShowFavorites(int client)
{
	s_View[client] = HopView_Favorites;
	char ids[HOP_FAVORITES_MAX][32];
	int count = Favorites_List(client, ids, sizeof(ids), sizeof(ids[]));
	Menu menu = new Menu(Menu_ServerHandler);
	menu.SetTitle("Titan Servers > Favourites\n ");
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
		menu.AddItem("", "No favourites yet: star servers on titan.tf/servers", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

/** Show the player's current view again (Back from a confirm panel). */
void Menu_Return(int client)
{
	Menu_Show(client, s_View[client], s_sViewKey[client]);
}

/** Back from a server list: a region or mode goes to its group list, the rest to the top. */
static void Menu_Back(int client)
{
	switch (s_View[client])
	{
		case HopView_Region: Menu_Show(client, HopView_Regions, "");
		case HopView_Mode: Menu_Show(client, HopView_Modes, "");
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

/** Confirm panel: map, players, region, then Join / Back. */
static void Menu_Confirm(int client, const char[] id)
{
	HopServer server;
	if (!Cache_FindServer(id, server))
	{
		Titan_PrintToChat(client, "That server is no longer listed.");
		Menu_Return(client);
		return;
	}
	strcopy(s_sConfirmId[client], sizeof(s_sConfirmId[]), id);
	Panel panel = new Panel();
	char line[160];
	Format(line, sizeof(line), "Join this server?\n \n%s\n ", server.name);
	panel.SetTitle(line);
	Format(line, sizeof(line), "Map: %s", server.map);
	panel.DrawText(line);
	if (server.bots > 0)
	{
		Format(line, sizeof(line), "Players: %d/%d (+%d bots)", server.players, server.slots, server.bots);
	}
	else
	{
		Format(line, sizeof(line), "Players: %d/%d", server.players, server.slots);
	}
	panel.DrawText(line);
	Format(line, sizeof(line), "Region: %s", server.regionName);
	panel.DrawText(line);
	if (server.locked)
	{
		panel.DrawText("Password protected: the game will ask for it.");
	}
	panel.DrawText(" ");
	panel.DrawItem("Join");
	panel.DrawItem("Back");
	panel.Send(client, Menu_ConfirmHandler, 30);
	delete panel;
}

public int Menu_ConfirmHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action != MenuAction_Select || !Hop_IsHuman(client))
	{
		return 0;
	}
	if (item == 2)
	{
		Menu_Return(client);
		return 0;
	}
	if (item != 1)
	{
		return 0;
	}
	HopServer server;
	if (!Cache_FindServer(s_sConfirmId[client], server))
	{
		Titan_PrintToChat(client, "That server is no longer listed.");
	}
	else if (!server.online)
	{
		Titan_PrintToChat(client, "That server just went offline.");
	}
	else if (server.full)
	{
		Titan_PrintToChat(client, "That server just filled up.");
	}
	else if (server.here)
	{
		Titan_PrintToChat(client, "You are already on this server.");
	}
	else
	{
		Join_ConnectTo(client, server.name, server.address);
	}
	return 0;
}
