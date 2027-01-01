// titan-items: the backpack (legacy titan/item/inventory/{inventory,chest,
// filter,search}.sp). Text after a command: backpack_search.sp. Lists come from GET /players/:id/inventory (grouped per
// item, legacy type/name order, ✔ = equipped in the active preset, ★ =
// favourite). Search text is sent as a query value (percent-encoded by
// titan-api, escaped server-side): the legacy SQL injection is gone.

/** Rows of a menu on one screen (keys 1-7). */
#define BACKPACK_ROWS_ON_SCREEN 7
/** A list position past every page: Backpack_Show makes it the last screen. */
#define BACKPACK_LAST_SCREEN 10000

void Backpack_Init()
{
	static const char inventory[][] = { "sm_bp", "sm_backpack", "sm_in", "sm_inv", "sm_inventory", "sm_item", "sm_items", "sm_sell" };
	for (int i = 0; i < sizeof(inventory); i++)
	{
		RegConsoleCmd(inventory[i], Command_Inventory, "Open your backpack: sm_bp [name]");
	}
	static const char search[][] = { "sm_si", "sm_search", "sm_searchinv", "sm_searchinventory" };
	for (int i = 0; i < sizeof(search); i++)
	{
		RegConsoleCmd(search[i], Command_SearchInventory, "Search your backpack: sm_si <text>");
	}
	static const char chests[][] = { "sm_ch", "sm_chest", "sm_chests", "sm_openchest", "sm_openchests" };
	for (int i = 0; i < sizeof(chests); i++)
	{
		RegConsoleCmd(chests[i], Command_Chests, "Your unopened chests: sm_chests [name]");
	}
}

public Action Command_Inventory(int client, int args)
{
	if (Items_IsHuman(client))
	{
		Backpack_LeaveLoadout(client);
		Backpack_OpenTyped(client, args, View_All);
	}
	return Plugin_Handled;
}

public Action Command_Chests(int client, int args)
{
	Action gate;
	if (!TitanChest_Command(client, gate))
	{
		return gate;
	}
	if (Items_IsHuman(client) && !ChestOpen_Resume(client, args)) // resumed: the 18+ question came before a chest
	{
		Backpack_LeaveLoadout(client);
		g_Menu[client].chestLook = false;
		Backpack_OpenTyped(client, args, View_Chests);
	}
	return Plugin_Handled;
}

public Action Command_SearchInventory(int client, int args)
{
	if (!Items_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (args < 1)
	{
		PrintToChat(client, "%s Add the name of an item after the command, like %s/si name tag%s.", CHAT_TAG, C_BLUE, C_WHITE);
	}
	Backpack_LeaveLoadout(client);
	Backpack_OpenTyped(client, args, View_All);
	return Plugin_Handled;
}

/**
 * Request a backpack list: from memory at once when cached, else from the API.
 * `search`: a search just typed, see Backpack_Settle.
 */
void Backpack_Open(int client, BackpackView view, const char[] filter, int page = 1, bool search = false)
{
	float startedAt = GetEngineTime();
	if (g_Menu[client].view != view || !StrEqual(g_Menu[client].filter, filter))
	{
		g_Menu[client].listPosition = 0;
	}
	g_Menu[client].view = view;
	strcopy(g_Menu[client].filter, sizeof(g_Menu[].filter), filter);
	g_Menu[client].page = page;
	g_Menu[client].searching = search;
	Titan_ResetLoading(client); // an older wait is over

	char path[96];
	if (!Items_PlayerPath(client, "/inventory", path, sizeof(path)))
	{
		Items_Unavailable(client);
		return;
	}
	char perf[16];
	InvCache_PerfName(view, perf, sizeof(perf));
	// Local first (titan-items/invcache.sp): a cached page renders at once; a stale
	// one is refreshed behind and redrawn by Backpack_OnPageRefreshed if it changed.
	JSON cached = InvCache_Get(client, view, filter, page);
	if (cached != null)
	{
		Items_RequestData(client); // a list still awaited from the API no longer opens
		Titan_ResetLoading(client); // opens without a request: a cancelled earlier wait does not block it
		Backpack_Display(client, view_as<JSONObject>(cached));
		delete cached;
		TitanPerf_Log(perf, "cache", startedAt);
		return;
	}
	Items_Loading(client);
	Titan_LoadingRetry(client, Backpack_Retry);
	InvCache_Fetch(client, view, filter, page, Items_RequestData(client), startedAt);
}

static void Backpack_Retry(int client, any data)
{
	char filter[64];
	strcopy(filter, sizeof(filter), g_Menu[client].filter);
	Backpack_Open(client, g_Menu[client].view, filter, g_Menu[client].page, g_Menu[client].searching);
}

/** A backpack page read for a waiting player (InvCache_OnPage). */
public void Backpack_OnList(int status, JSON body, const char[] error, any data)
{
	int client = Items_RequestClient(data);
	if (client == 0 || !Titan_HideLoading(client))
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Titan_LoadingFailed(client, "Your items did not load.");
		return;
	}
	Backpack_Display(client, view_as<JSONObject>(body));
}

/**
 * A page was refreshed behind: redraw the list when it is still on screen and
 * its rows changed (client 0: the player left).
 */
void Backpack_OnPageRefreshed(int client)
{
	if (client == 0 || !g_Menu[client].listOpen || !Items_IsHuman(client))
	{
		return;
	}
	char filter[64];
	strcopy(filter, sizeof(filter), g_Menu[client].filter);
	JSON body = InvCache_Get(client, g_Menu[client].view, filter, g_Menu[client].page, false);
	if (body == null)
	{
		return;
	}
	int sig;
	Menu menu = Backpack_Build(client, view_as<JSONObject>(body), sig);
	delete body;
	if (sig == g_Menu[client].listSig)
	{
		delete menu; // same rows: the player's menu stays as it is
		return;
	}
	Backpack_Show(client, menu, sig);
}

/** Build and show one list page. */
static void Backpack_Display(int client, JSONObject obj)
{
	if (Backpack_Settle(client, obj))
	{
		return;
	}
	int sig;
	Menu menu = Backpack_Build(client, obj, sig);
	Backpack_Show(client, menu, sig);
}

static void Backpack_Show(int client, Menu menu, int sig)
{
	if (g_Menu[client].listPosition >= menu.ItemCount)
	{
		g_Menu[client].listPosition = (menu.ItemCount - 1) / BACKPACK_ROWS_ON_SCREEN * BACKPACK_ROWS_ON_SCREEN;
	}
	menu.DisplayAt(client, g_Menu[client].listPosition, MENU_TIME_FOREVER);
	// After DisplayAt: the list it replaces is cancelled inside the call.
	g_Menu[client].listOpen = true;
	g_Menu[client].listSig = sig;
	Backpack_Opened(client);
}

/** The player looks at their inventory (#2089): told to the tasks, at most once a minute. */
static void Backpack_Opened(int client)
{
	static float next[MAXPLAYERS + 1];
	static int owner[MAXPLAYERS + 1];
	int userid = GetClientUserId(client);
	if (owner[client] == userid && GetEngineTime() < next[client])
	{
		return;
	}
	if (GetFeatureStatus(FeatureType_Native, "Law_Progress") != FeatureStatus_Available)
	{
		return;
	}
	owner[client] = userid;
	next[client] = GetEngineTime() + 60.0;
	Law_Progress(client, 0, LAW_OPEN_INVENTORY);
}

/** The menu of one list page; `sig` hashes its rows (redraw only on a change). */
static Menu Backpack_Build(int client, JSONObject obj, int &sig)
{
	JSONArray rows = view_as<JSONArray>(obj.Get("items"));
	int page = obj.GetInt("page");
	int pages = obj.GetInt("pages");

	Menu menu = new Menu(Backpack_MenuHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel | MenuAction_DisplayItem);
	switch (g_Menu[client].view)
	{
		case View_All:
		{
			Titan_MenuTitle(menu, "Backpack\n \n");
			menu.AddItem("#web", "[Web UI: Inventory]");
			menu.AddItem("#type", "[Filter: Type]");
			menu.AddItem("#rarity", "[Filter: Rarity]");
			menu.AddItem("#unusual", "[Filter: Unusual]");
			menu.AddItem("#search", "[Filter: Search]");
		}
		case View_Chests:
		{
			if (g_Menu[client].filter[0] != '\0')
			{
				Titan_MenuTitle(menu, "Backpack -> Chests -> \"" ... FIT_NAME ... "\"\n \n" ... TITAN_WINNINGS_NOTE, g_Menu[client].filter);
			}
			else
			{
				Titan_MenuTitle(menu, "Backpack -> Chests%s\n \n" ... TITAN_WINNINGS_NOTE, g_Menu[client].chestLook ? " -> What's inside" : "\nPick one to open it");
			}
			menu.AddItem("#web", "[Web UI: Chests]");
			menu.AddItem("#look", g_Menu[client].chestLook ? "[Open chests instead]" : "[See what's inside first]");
		}
		case View_Unusual:
		{
			Titan_MenuTitle(menu, "Backpack -> Unusual\n \n");
		}
		case View_Search:
		{
			Titan_MenuTitle(menu, "Backpack -> \"" ... FIT_NAME ... "\"\n \n", g_Menu[client].filter);
		}
		default:
		{
			char shown[64], type[64], find[64];
			InvCache_SplitFilter(g_Menu[client].filter, type, sizeof(type), find, sizeof(find));
			Categories_Name(type, shown, sizeof(shown));
			if (find[0] != '\0')
			{
				Titan_MenuTitle(menu, "Backpack -> %s -> \"" ... FIT_NAME ... "\"\n \n", shown, find);
			}
			else
			{
				Titan_MenuTitle(menu, "Backpack -> %s\n \n", shown);
			}
		}
	}
	if (g_Menu[client].view == View_Type && g_Menu[client].fromLoadout)
	{
		if (StrEqual(g_Menu[client].region, "title"))
		{
			int t = Slots_IndexOf("title"); // A title is never rolled at random; None shows no title (#945).
			menu.AddItem("#none", t >= 0 && g_bSlotFilled[client][t] ? "None" : "✔ None");
		}
		else if (LoadoutFind_CanBeRandom(g_Menu[client].region))
		{
			menu.AddItem("#random", "Random");
		}
	}

	int count = rows == null ? 0 : rows.Length;
	sig = 17 + page * 31 + pages * 7 + count;
	char id[ITEM_ID_LEN];
	char name[ITEM_NAME_LEN];
	char quality[32];
	char display[256];
	for (int i = 0; i < count; i++)
	{
		JSONObject row = view_as<JSONObject>(rows.Get(i));
		row.GetString("inventoryId", id, sizeof(id));
		row.GetString("name", name, sizeof(name));
		row.GetString("quality", quality, sizeof(quality));
		int quantity = row.GetInt("count");
		Format(display, sizeof(display), "%s%s%s " ... FIT_NAME, row.GetBool("equipped") ? "✔ " : "", row.GetBool("favourite") ? "★ " : "", quality, name);
		if (quantity >= 2)
		{
			Format(display, sizeof(display), "%s [x%d]", display, quantity);
		}
		Titan_RemoveHexColors(display, sizeof(display));
		menu.AddItem(id, display);
		sig = Items_Hash(Items_Hash(sig, id), display);
		delete row;
	}
	delete rows;
	if (page < pages)
	{
		menu.AddItem("#more", "[More...]");
	}
	if (count == 0)
	{
		menu.AddItem("", "Empty.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	Titan_FitMenu(menu, "backpack");
	return menu;
}

public int Backpack_MenuHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action == MenuAction_DisplayItem)
	{
		// Next and Back call nothing else: a redraw behind stays on the screen the player turned to.
		if (item < g_Menu[client].listPosition || item >= g_Menu[client].listPosition + BACKPACK_ROWS_ON_SCREEN)
		{
			g_Menu[client].listPosition = item;
		}
		return 0;
	}
	if (action == MenuAction_Cancel || action == MenuAction_Select)
	{
		g_Menu[client].listOpen = false; // replaced, closed or answered: no redraw behind
	}
	if (!Items_IsHuman(client))
	{
		return 0;
	}
	if (action == MenuAction_Cancel)
	{
		if (item == MenuCancel_ExitBack)
		{
			Backpack_Back(client);
		}
		return 0;
	}
	if (action != MenuAction_Select)
	{
		return 0;
	}
	char info[ITEM_ID_LEN];
	menu.GetItem(item, info, sizeof(info));
	if (StrEqual(info, "#web"))
	{
		Items_OpenWeb(client, "Titan", g_Menu[client].view == View_Chests ? "/inventory?category=Chest" : "/inventory");
	}
	else if (StrEqual(info, "#look"))
	{
		g_Menu[client].chestLook = !g_Menu[client].chestLook;
		Backpack_ProcessPrevious(client);
	}
	else if (StrEqual(info, "#type"))
	{
		Backpack_TypePicker(client);
	}
	else if (StrEqual(info, "#rarity"))
	{
		Backpack_RarityPicker(client);
	}
	else if (StrEqual(info, "#unusual"))
	{
		Backpack_Open(client, View_Unusual, "");
	}
	else if (StrEqual(info, "#search"))
	{
		Search_Ask(client);
	}
	else if (StrEqual(info, "#random"))
	{
		strcopy(g_Selected[client].name, sizeof(g_Selected[].name), "Item");
		strcopy(g_Selected[client].quality, sizeof(g_Selected[].quality), "Random");
		Actions_EquipRandom(client);
	}
	else if (StrEqual(info, "#none"))
	{
		int t = Slots_IndexOf("title");
		if (t >= 0 && g_bSlotFilled[client][t])
		{
			strcopy(g_Selected[client].name, sizeof(g_Selected[].name), g_sSlotName[client][t]);
			strcopy(g_Selected[client].quality, sizeof(g_Selected[].quality), g_sSlotQuality[client][t]);
			Actions_Unequip(client, "title");
			PrintToChat(client, "%s No title shows now. Type %s!titles%s to pick one again.", CHAT_TAG, C_BLUE, C_WHITE);
		}
		else
		{
			PrintToChat(client, "%s You show no title.", CHAT_TAG);
			Backpack_ProcessPrevious(client);
		}
	}
	else if (StrEqual(info, "#more"))
	{
		g_Menu[client].listPosition = 0;
		Backpack_Open(client, g_Menu[client].view, g_Menu[client].filter, g_Menu[client].page + 1);
	}
	else
	{
		g_Menu[client].listPosition = menu.Selection;
		if (g_Menu[client].view != View_Chests || !Backpack_PickChest(client, info))
		{
			Inspect_Open(client, info);
		}
	}
	return 0;
}

/** A chest of the chest list: opened at once, or what is inside it. False when it is not in memory. */
static bool Backpack_PickChest(int client, const char[] inventoryId)
{
	SelectedItem item;
	bool fresh;
	if (!Inspect_FromCache(client, inventoryId, item, fresh) || !ChestOpen_IsFunction(item.itemFn))
	{
		return false;
	}
	if (g_Menu[client].chestLook)
	{
		g_Selected[client] = item;
		Contents_Open(client, 0);
		return true;
	}
	ChestOpen_ByRef(client, item.itemRef, item.name, ChestOpen_IsFragment(item.itemFn), true);
	return true;
}

static void Backpack_Back(int client)
{
	if (g_Menu[client].page > 1)
	{
		g_Menu[client].listPosition = BACKPACK_LAST_SCREEN;
		Backpack_Open(client, g_Menu[client].view, g_Menu[client].filter, g_Menu[client].page - 1);
		return;
	}
	char find[64], whole[64];
	Backpack_Find(client, find, sizeof(find), whole, sizeof(whole));
	if (find[0] != '\0')
	{
		Backpack_OpenWhole(client); // the list the search was made in
		return;
	}
	switch (g_Menu[client].view)
	{
		case View_All, View_Chests:
		{
			g_Menu[client].listPosition = 0;
			Store_Menu(client);
		}
		case View_Type:
		{
			if (g_Menu[client].fromLoadout)
			{
				Backpack_LeaveLoadout(client);
				Loadout_Menu(client);
			}
			else
			{
				Backpack_TypePicker(client);
			}
		}
		case View_Rarity:
		{
			Backpack_RarityPicker(client);
		}
		default:
		{
			Backpack_Open(client, View_All, "");
		}
	}
}

/** Legacy Inventory_ProcessPreviousDomain: back to the list (or loadout) the player came from; !titles stays open. */
void Backpack_ProcessPrevious(int client)
{
	if (g_Menu[client].fromLoadout && !g_Menu[client].titleList)
	{
		Backpack_LeaveLoadout(client);
		Loadout_Menu(client);
		return;
	}
	char filter[64];
	strcopy(filter, sizeof(filter), g_Menu[client].filter);
	Backpack_Open(client, g_Menu[client].view, filter, g_Menu[client].page > 0 ? g_Menu[client].page : 1); // 0: no list was open yet
}
