// titan-store: shop menus (legacy titan/item/shop/shop.sp + search.sp):
// main menu, Hot / On Sale / Newest, Browse Shop categories and text search,
// all filtered and sorted from the in-memory catalog.

enum StoreSort
{
	Sort_SaleThenPrice = 0,  // ORDER BY sale DESC, item_price ASC
	Sort_SaleThenName,       // ORDER BY sale DESC, item_name ASC
	Sort_SaleThenNewest,     // ORDER BY sale DESC, item_id DESC
	Sort_Sale,               // ORDER BY sale DESC
	Sort_Sold,               // ORDER BY sold DESC
	Sort_Newest,             // ORDER BY item_id DESC
	Sort_Name                // ORDER BY item_name ASC
}

enum struct ShopCategory
{
	char key[32];
	char label[32];
	char typeLike[32];   // item_type LIKE %…% ("" = use slot)
	int slot;            // loadoutid (0 = use typeLike)
	StoreSort sort;
}

static ShopCategory s_Categories[16];
static int s_CategoryCount;
static StoreSort s_SortMode;

static void Menus_AddCategory(const char[] key, const char[] label, const char[] typeLike, int slot, StoreSort sort)
{
	ShopCategory cat;
	strcopy(cat.key, sizeof(cat.key), key);
	strcopy(cat.label, sizeof(cat.label), label);
	strcopy(cat.typeLike, sizeof(cat.typeLike), typeLike);
	cat.slot = slot;
	cat.sort = sort;
	s_Categories[s_CategoryCount++] = cat;
}

void Menus_Init()
{
	Menus_AddCategory("Miscellaneous", "Miscellaneous", "Miscellaneous", 0, Sort_SaleThenPrice);
	Menus_AddCategory("Passive", "Passive", "Passive", 0, Sort_SaleThenPrice);
	Menus_AddCategory("Consumable", "Consumables", "Consumable", 0, Sort_SaleThenPrice);
	Menus_AddCategory("Emotes", "Emotes", "Emote", 0, Sort_SaleThenNewest);
	Menus_AddCategory("Name Tags", "Name Tags", "", 3, Sort_SaleThenName);
	Menus_AddCategory("Name Dyes", "Name Dyes", "", 4, Sort_SaleThenPrice);
	Menus_AddCategory("Chat Dyes", "Chat Dyes", "", 5, Sort_SaleThenName);
	Menus_AddCategory("Battle Calls", "Battle Calls", "Battle Call", 0, Sort_SaleThenPrice);
	Menus_AddCategory("Medic Cries", "Medic Cries", "", 7, Sort_SaleThenPrice);
	Menus_AddCategory("Taunt Reactions", "Taunt Reactions", "", 8, Sort_SaleThenPrice);
	Menus_AddCategory("Ubercharge Reactions", "Übercharge Effects", "", 9, Sort_SaleThenPrice);
	Menus_AddCategory("Death Cries", "Death Cries", "", 15, Sort_SaleThenPrice);
	Menus_AddCategory("Trails", "Trails", "", 16, Sort_SaleThenName);
	Menus_AddCategory("REM", "Round End Music", "", 24, Sort_SaleThenName);
	Menus_AddCategory("Dispenser Theme", "Dispenser Theme", "", 22, Sort_SaleThenName);
	Menus_AddCategory("Charge Reaction", "Charge Reaction", "", 23, Sort_SaleThenName);

	RegConsoleCmd("sm_buy", Command_Shop, "Open the item shop");
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (StrContains(map, "rp_") == -1)
	{
		// legacy: sm_shop is left to the roleplay mod on rp_ maps
		RegConsoleCmd("sm_shop", Command_Shop, "Open the item shop");
	}
	RegConsoleCmd("sm_ss", Command_SearchShop, "Search the item shop: sm_ss <text>");
	RegConsoleCmd("sm_searchsh", Command_SearchShop, "Search the item shop: sm_ss <text>");
	RegConsoleCmd("sm_searchshop", Command_SearchShop, "Search the item shop: sm_ss <text>");
}

/* ------------------------------- main menu -------------------------------- */

public Action Command_Shop(int client, int args)
{
	if (Store_IsHuman(client))
	{
		Menus_ShowMain(client);
	}
	return Plugin_Handled;
}

void Menus_ShowMain(int client)
{
	char wallet[32];
	Store_FormatWallet(Store_GetCredits(client), wallet, sizeof(wallet));
	Menu menu = new Menu(Menus_MainHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Item Shop\nWallet: %s\n \n", wallet);
	menu.AddItem("Web", "Web UI: Shop\nBrowse the shop on the web.\n \n");
	menu.AddItem("Cart", "Shopping Cart\nView your shopping cart.\n \n");
	menu.AddItem("Hot", "Hot Items\nSee what's popular right now.\n \n");
	menu.AddItem("Sale", "On Sale\nSweep home items that are on\ndiscount for a limited period of\ntime!\n \n");
	menu.AddItem("New", "Newest Items\nView items that has been\nrecently added.\n \n");
	menu.AddItem("Browse", "Browse Shop\nBrowse through all the items\navailable in the shop.\n \n");
	menu.AddItem("Search", "Search\nSearch for a specific set of\nitems in the shop.\n \n");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menus_MainHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char key[16];
		menu.GetItem(param, key, sizeof(key));
		g_iPage[client] = 0;
		if (StrEqual(key, "Cart"))
		{
			Web_Open(client, "Shopping Cart", "/cart");
		}
		else if (StrEqual(key, "Web"))
		{
			Web_Open(client, "Shop", "/shop");
		}
		else if (StrEqual(key, "Browse"))
		{
			Menus_ShowBrowse(client);
		}
		else if (StrEqual(key, "Search"))
		{
			Menus_ShowMain(client);
			Titan_PrintToChat(client, "Type \x0700BFFF/ss <item name>\x01 to search for an item in the item shop.");
		}
		else
		{
			Menus_ShowCategory(client, key);
		}
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		// legacy Command_Store: the store hub belongs to titan-items
		FakeClientCommandEx(client, "sm_store");
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/* ------------------------------ browse menu ------------------------------- */

void Menus_ShowBrowse(int client)
{
	char wallet[32];
	Store_FormatWallet(Store_GetCredits(client), wallet, sizeof(wallet));
	Menu menu = new Menu(Menus_BrowseHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("Shop\nWallet: %s\n \n", wallet);
	for (int i = 0; i < s_CategoryCount; i++)
	{
		menu.AddItem(s_Categories[i].key, s_Categories[i].label);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menus_BrowseHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char key[32];
		menu.GetItem(param, key, sizeof(key));
		g_iPage[client] = 0;
		Menus_ShowCategory(client, key);
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Menus_ShowMain(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/* ------------------------------ item lists -------------------------------- */

public Action Command_SearchShop(int client, int args)
{
	if (!Store_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (args < 1)
	{
		Menus_ShowMain(client);
		Titan_PrintToChat(client, "Please add the name of the item you want to search for after the command.");
		return Plugin_Handled;
	}
	GetCmdArgString(g_sSearch[client], sizeof(g_sSearch[]));
	StripQuotes(g_sSearch[client]);
	TrimString(g_sSearch[client]);
	g_iPage[client] = 0;
	Menus_ShowCategory(client, "Search");
	return Plugin_Handled;
}

static int Menus_FindCategory(const char[] key)
{
	for (int i = 0; i < s_CategoryCount; i++)
	{
		if (StrEqual(s_Categories[i].key, key))
		{
			return i;
		}
	}
	return -1;
}

/** Case-insensitive "quality name" (hex stripped) or type contains `needle`. */
static bool Menus_MatchesSearch(const CatalogItem item, const char[] needle)
{
	char hay[160];
	Store_DisplayName(item.quality, item.name, hay, sizeof(hay));
	return StrContains(hay, needle, false) != -1 || StrContains(item.type, needle, false) != -1;
}

public int Menus_Compare(int index1, int index2, Handle array, Handle hndl)
{
	ArrayList list = view_as<ArrayList>(array);
	CatalogItem a, b;
	Catalog_GetAt(list.Get(index1), a);
	Catalog_GetAt(list.Get(index2), b);
	switch (s_SortMode)
	{
		case Sort_Sold:
		{
			return b.sold - a.sold;
		}
		case Sort_Newest:
		{
			return Menus_CompareNewest(a, b);
		}
		case Sort_Name:
		{
			return strcmp(a.name, b.name, false);
		}
	}
	if (a.sale != b.sale)
	{
		return a.sale > b.sale ? -1 : 1;
	}
	switch (s_SortMode)
	{
		case Sort_SaleThenPrice:
		{
			return a.price - b.price;
		}
		case Sort_SaleThenName:
		{
			return strcmp(a.name, b.name, false);
		}
		case Sort_SaleThenNewest:
		{
			return Menus_CompareNewest(a, b);
		}
	}
	return 0;
}

static int Menus_CompareNewest(const CatalogItem a, const CatalogItem b)
{
	if (a.at != b.at)
	{
		return b.at - a.at;
	}
	return StringToInt(b.id) - StringToInt(a.id);
}

/** Open a list: "Hot", "Sale", "New", "Search" or a Browse category key. */
void Menus_ShowCategory(int client, const char[] key)
{
	if (Catalog_Count() == 0)
	{
		Titan_PrintToChat(client, "The shop is still loading. Please try again in a moment.");
		Catalog_Sync();
		return;
	}
	strcopy(g_sCategory[client], sizeof(g_sCategory[]), key);

	char title[96];
	int limit = 0;
	int category = Menus_FindCategory(key);
	if (StrEqual(key, "Hot"))
	{
		strcopy(title, sizeof(title), "Item Shop -> Hot\n \n");
		s_SortMode = Sort_Sold;
		limit = 10;
	}
	else if (StrEqual(key, "Sale"))
	{
		strcopy(title, sizeof(title), "Item Shop -> On Sale\n \n");
		s_SortMode = Sort_Sale;
	}
	else if (StrEqual(key, "New"))
	{
		strcopy(title, sizeof(title), "Item Shop -> Newest Items\n \n");
		s_SortMode = Sort_Newest;
		limit = 100;
	}
	else if (StrEqual(key, "Search"))
	{
		Format(title, sizeof(title), "Item Shop -> \"%s\"\n \n", g_sSearch[client]);
		s_SortMode = Sort_Name;
	}
	else if (category != -1)
	{
		Format(title, sizeof(title), "Item Shop -> %s\n \n", s_Categories[category].key);
		s_SortMode = s_Categories[category].sort;
	}
	else
	{
		Titan_PrintToChat(client, "Failed to retrieve items.");
		return;
	}

	ArrayList list = new ArrayList();
	CatalogItem item;
	for (int i = 0; i < Catalog_Count(); i++)
	{
		Catalog_GetAt(i, item);
		bool match;
		if (StrEqual(key, "Sale"))
		{
			match = item.sale > 0.0;
		}
		else if (StrEqual(key, "Search"))
		{
			match = Menus_MatchesSearch(item, g_sSearch[client]);
		}
		else if (category != -1)
		{
			match = s_Categories[category].slot > 0
				? item.slot == s_Categories[category].slot
				: StrContains(item.type, s_Categories[category].typeLike, false) != -1;
		}
		else
		{
			match = true; // Hot / New: whole catalog
		}
		if (match)
		{
			list.Push(i);
		}
	}
	list.SortCustom(Menus_Compare);

	Menu menu = new Menu(Menus_ListHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	menu.SetTitle("%s", title);
	char line[192], display[160], price[24];
	int count = limit > 0 && list.Length > limit ? limit : list.Length;
	for (int i = 0; i < count; i++)
	{
		Catalog_GetAt(list.Get(i), item);
		Store_DisplayName(item.quality, item.name, display, sizeof(display));
		Store_FormatCents(Store_UnitPrice(item), price, sizeof(price));
		if (item.sale > 0.0)
		{
			Format(line, sizeof(line), "%s [%s] (-%.0f%%)", display, price, item.sale * 100.0);
		}
		else
		{
			Format(line, sizeof(line), "%s [%s]", display, price);
		}
		menu.AddItem(item.id, line);
	}
	delete list;
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", StrEqual(key, "Sale") ? "No items are on sale." : "No items found.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, g_iPage[client], MENU_TIME_FOREVER);
}

public int Menus_ListHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char id[STORE_ID_LEN];
		menu.GetItem(param, id, sizeof(id));
		g_iPage[client] = menu.Selection;
		Inspect_Show(client, id);
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		g_iPage[client] = 0;
		Menus_ShowBrowse(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/** Back from the item panel: the list the player came from. */
void Menus_Back(int client)
{
	if (g_sCategory[client][0] == '\0')
	{
		Menus_ShowMain(client);
		return;
	}
	char key[32];
	strcopy(key, sizeof(key), g_sCategory[client]);
	Menus_ShowCategory(client, key);
}
