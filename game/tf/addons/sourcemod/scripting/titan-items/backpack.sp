// titan-items: the backpack (legacy titan/item/inventory/{inventory,chest,
// filter,search}.sp). Lists come from GET /players/:id/inventory (grouped per
// item, legacy type/name order, ✔ = equipped in the active preset, ★ =
// favourite). Search text is sent as a query value (percent-encoded by
// titan-api, escaped server-side): the legacy SQL injection is gone.

static const char g_TypeFilters[][][] =
{
	{ "Miscellaneous", "Miscellaneous" }, { "Passive", "Passive" }, { "Consumable", "Consumables" },
	{ "Emote", "Emotes" }, { "Badge", "Badge" }, { "Name Tag", "Name Tags" }, { "Name Dye", "Name Paints" },
	{ "Chat Dye", "Chat Paints" }, { "Battle Call", "Battle Cries" }, { "Medic Cry", "Medic Calls" },
	{ "Taunt Reaction", "Taunt Music" }, { "Ubercharge Reaction", "Ubercharge Music" },
	{ "Death Cry", "Death Cries" }, { "Trail", "Trails" }, { "REM", "Round End Music" },
	{ "Dispenser Theme", "Dispenser Music" }, { "Spawn Music", "Spawn Music" }, { "Upgrade Station Music", "Upgrade Station Music" }, { "Charge Reaction", "Charge Reaction" },
	{ "Weapon", "Weapon" }, { "Prefix Divider", "Prefix Dividers" }, { "Hud Title", "Hud Titles" }, { "Join Message", "Join Messages" },
	{ "Join Team Message", "Join Team Messages" }, { "Leave Message", "Leave Messages" }, { "Death Card", "Death Cards" }, { "Gravestone Message", "Gravestone Messages" },
	{ "Spectator Tag", "Spectator Tags" }, { "Dead Tag", "*DEAD* Tags" }, { "Chat Bubble", "Chat Bubbles" }, { "Building Title", "Building Titles" }, { "Death Ragdoll", "Death Ragdolls" }
};

static const char g_Rarities[][] =
{
	"Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic", "Holy", "Divine", "Grand", "Sacred", "Exotic", "Corrupted", "Lost", "Titanium"
};

/**
 * Shortcut commands that open one type of the backpack (legacy
 * Command_LoadoutFilter_*): command, the type's name players see (the command
 * docs read it, scripts/game/docs-gen.ts), stored type (#846).
 */
static const char g_TypeCommands[][][] =
{
	{ "sm_misc", "Miscellaneous", "Miscellaneous" }, { "sm_miscellaneous", "Miscellaneous", "Miscellaneous" },
	{ "sm_passive", "Passive", "Passive" }, { "sm_consumables", "Consumable", "Consumable" },
	{ "sm_em", "Emote", "Emote" }, { "sm_emote", "Emote", "Emote" }, { "sm_emotes", "Emote", "Emote" },
	{ "sm_bad", "Badge", "Badge" }, { "sm_badge", "Badge", "Badge" }, { "sm_badges", "Badge", "Badge" },
	{ "sm_nt", "Name Tag", "Name Tag" }, { "sm_nd", "Name Paint", "Name Dye" }, { "sm_cd", "Chat Paint", "Chat Dye" },
	{ "sm_bca", "Battle Cry", "Battle Call" }, { "sm_mc", "Medic Call", "Medic Cry" },
	{ "sm_ur", "Ubercharge Music", "Ubercharge Reaction" }, { "sm_dc", "Death Cry", "Death Cry" },
	{ "sm_trail", "Trail", "Trail" }, { "sm_trails", "Trail", "Trail" }, { "sm_rem", "REM", "REM" }, { "sm_rems", "REM", "REM" },
	{ "sm_dt", "Dispenser Music", "Dispenser Theme" }, { "sm_cr", "Charge Reaction", "Charge Reaction" },
	{ "sm_wep", "Weapon", "Weapon" }, { "sm_allbubbles", "Chat Bubble", "Chat Bubble" }
};

void Backpack_Init()
{
	static const char inventory[][] = { "sm_bp", "sm_backpack", "sm_in", "sm_inv", "sm_inventory", "sm_item", "sm_items", "sm_sell" };
	for (int i = 0; i < sizeof(inventory); i++)
	{
		RegConsoleCmd(inventory[i], Command_Inventory, "Open your backpack");
	}
	static const char search[][] = { "sm_si", "sm_search", "sm_searchinv", "sm_searchinventory" };
	for (int i = 0; i < sizeof(search); i++)
	{
		RegConsoleCmd(search[i], Command_SearchInventory, "Search your backpack: sm_si <text>");
	}
	static const char chests[][] = { "sm_ch", "sm_chest", "sm_chests", "sm_openchest", "sm_openchests" };
	for (int i = 0; i < sizeof(chests); i++)
	{
		RegConsoleCmd(chests[i], Command_Chests, "Your unopened chests");
	}
	for (int i = 0; i < sizeof(g_TypeCommands); i++)
	{
		RegConsoleCmd(g_TypeCommands[i][0], Command_TypeShortcut, "Backpack items of one type");
	}
}

public Action Command_Inventory(int client, int args)
{
	if (Items_IsHuman(client))
	{
		g_Menu[client].fromLoadout = false;
		g_Menu[client].region[0] = '\0';
		Backpack_Open(client, View_All, "");
	}
	return Plugin_Handled;
}

public Action Command_Chests(int client, int args)
{
	Action gate;
	if (!TitanArcade_Command(client, gate))
	{
		return gate;
	}
	if (Items_IsHuman(client))
	{
		Backpack_Open(client, View_Chests, "");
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
		Backpack_Open(client, View_All, "");
		PrintToChat(client, "%s Please add the name of the item you want to search for after the command.", CHAT_TAG);
		return Plugin_Handled;
	}
	char text[32];
	GetCmdArgString(text, sizeof(text));
	StripQuotes(text);
	TrimString(text);
	Backpack_Open(client, View_Search, text);
	return Plugin_Handled;
}

public Action Command_TypeShortcut(int client, int args)
{
	if (!Items_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char command[32];
	GetCmdArg(0, command, sizeof(command));
	for (int i = 0; i < sizeof(g_TypeCommands); i++)
	{
		if (StrEqual(command, g_TypeCommands[i][0], false))
		{
			Backpack_Open(client, View_Type, g_TypeCommands[i][2]);
			break;
		}
	}
	return Plugin_Handled;
}

/** Request a backpack list: from memory at once when cached, else from the API. */
void Backpack_Open(int client, BackpackView view, const char[] filter, int page = 1)
{
	float startedAt = GetEngineTime();
	if (g_Menu[client].view != view || !StrEqual(g_Menu[client].filter, filter))
	{
		g_Menu[client].listPosition = 0;
	}
	g_Menu[client].view = view;
	strcopy(g_Menu[client].filter, sizeof(g_Menu[].filter), filter);
	g_Menu[client].page = page;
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
	InvCache_Fetch(client, view, filter, page, Items_RequestData(client), startedAt);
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
		Items_Unavailable(client);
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
	int sig;
	Menu menu = Backpack_Build(client, obj, sig);
	Backpack_Show(client, menu, sig);
}

static void Backpack_Show(int client, Menu menu, int sig)
{
	menu.DisplayAt(client, g_Menu[client].listPosition, MENU_TIME_FOREVER);
	// After DisplayAt: the list it replaces is cancelled inside the call.
	g_Menu[client].listOpen = true;
	g_Menu[client].listSig = sig;
}

/** The menu of one list page; `sig` hashes its rows (redraw only on a change). */
static Menu Backpack_Build(int client, JSONObject obj, int &sig)
{
	JSONArray rows = view_as<JSONArray>(obj.Get("items"));
	int page = obj.GetInt("page");
	int pages = obj.GetInt("pages");

	Menu menu = new Menu(Backpack_MenuHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	switch (g_Menu[client].view)
	{
		case View_All:
		{
			Titan_MenuTitle(menu, "Backpack\n \n");
			menu.AddItem("#web", "[Web UI: Inventory]");
			menu.AddItem("#type", "[Filter: Type]");
			menu.AddItem("#rarity", "[Filter: Rarity]");
			menu.AddItem("#search", "[Filter: Search]");
		}
		case View_Chests:
		{
			Titan_MenuTitle(menu, "Backpack -> Chests\n \n");
			menu.AddItem("#web", "[Web UI: Chests]");
		}
		case View_Search:
		{
			Titan_MenuTitle(menu, "Backpack -> \"%s\"\n \n", g_Menu[client].filter);
		}
		default:
		{
			char shown[64];
			TitanItems_TypeName(g_Menu[client].filter, shown, sizeof(shown));
			Titan_MenuTitle(menu, "Backpack -> %s\n \n", shown);
		}
	}
	if (g_Menu[client].view == View_Type && g_Menu[client].fromLoadout)
	{
		if (StrEqual(g_Menu[client].region, "title"))
		{
			int t = Slots_IndexOf("title"); // A title is never rolled at random; None shows no title (#945).
			menu.AddItem("#none", t >= 0 && g_bSlotFilled[client][t] ? "None" : "✔ None");
		}
		else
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
		Format(display, sizeof(display), "%s%s%s %s", row.GetBool("equipped") ? "✔ " : "", row.GetBool("favourite") ? "★ " : "", quality, name);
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
	return menu;
}

public int Backpack_MenuHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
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
		Items_OpenWeb(client, "Titan", g_Menu[client].view == View_Chests ? "/casino/chests" : "/inventory");
	}
	else if (StrEqual(info, "#type"))
	{
		Backpack_TypePicker(client);
	}
	else if (StrEqual(info, "#rarity"))
	{
		Backpack_RarityPicker(client);
	}
	else if (StrEqual(info, "#search"))
	{
		Backpack_Open(client, View_All, "");
		PrintToChat(client, "%s Type %s/si <item name>%s to search for an item in your inventory.", CHAT_TAG, C_BLUE, C_WHITE);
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
		Backpack_Open(client, g_Menu[client].view, g_Menu[client].filter, g_Menu[client].page + 1);
	}
	else
	{
		g_Menu[client].listPosition = menu.Selection;
		Inspect_Open(client, info);
	}
	return 0;
}

static void Backpack_Back(int client)
{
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
				g_Menu[client].fromLoadout = false;
				g_Menu[client].region[0] = '\0';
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

/** Legacy Inventory_ProcessPreviousDomain: back to the list (or loadout) the player came from. */
void Backpack_ProcessPrevious(int client)
{
	if (g_Menu[client].fromLoadout)
	{
		g_Menu[client].fromLoadout = false;
		g_Menu[client].region[0] = '\0';
		Loadout_Menu(client);
		return;
	}
	char filter[64];
	strcopy(filter, sizeof(filter), g_Menu[client].filter);
	Backpack_Open(client, g_Menu[client].view, filter);
}

void Backpack_TypePicker(int client)
{
	Menu menu = new Menu(Backpack_TypePickerHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "Backpack\n \n");
	for (int i = 0; i < sizeof(g_TypeFilters); i++)
	{
		menu.AddItem(g_TypeFilters[i][0], g_TypeFilters[i][1]);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Backpack_TypePickerHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Items_IsHuman(client))
	{
		Backpack_Open(client, View_All, "");
	}
	else if (action == MenuAction_Select && Items_IsHuman(client))
	{
		char type[ITEM_TYPE_LEN];
		menu.GetItem(item, type, sizeof(type));
		Backpack_Open(client, View_Type, type);
	}
	return 0;
}

void Backpack_RarityPicker(int client)
{
	Menu menu = new Menu(Backpack_RarityPickerHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "Backpack\n \n");
	for (int i = 0; i < sizeof(g_Rarities); i++)
	{
		menu.AddItem(g_Rarities[i], g_Rarities[i]);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Backpack_RarityPickerHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Items_IsHuman(client))
	{
		Backpack_Open(client, View_All, "");
	}
	else if (action == MenuAction_Select && Items_IsHuman(client))
	{
		char rarity[32];
		menu.GetItem(item, rarity, sizeof(rarity));
		Backpack_Open(client, View_Rarity, rarity);
	}
	return 0;
}
