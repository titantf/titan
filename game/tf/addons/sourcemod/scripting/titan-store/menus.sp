// titan-store: shop menus (legacy titan/item/shop/shop.sp + search.sp):
// main menu, Hot / On Sale / Newest, Browse Shop categories (./categories.sp,
// the website shop's list), all filtered and sorted from the in-memory catalog.
// Text search: ./menus_search.sp.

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

static StoreSort s_SortMode;

// Sorted lists (catalog indexes) per list key, kept until the catalog changes:
// a page is then a copy of a ready list, not a sort of the whole catalog.
static StringMap s_Lists;
static int s_iListsVersion = -1;

/** The order of a category's list (the legacy shop's; new categories: sale, then price). */
static StoreSort Menus_SortOf(const char[] type)
{
	if (StrEqual(type, "Emote"))
	{
		return Sort_SaleThenNewest;
	}
	if (StrEqual(type, "Name Tag") || StrEqual(type, "Chat Dye") || StrEqual(type, "Trail") || StrEqual(type, "REM")
		|| StrEqual(type, "Dispenser Theme") || StrEqual(type, "Spawn Music") || StrEqual(type, "Upgrade Station Music")
		|| StrEqual(type, "Charge Reaction"))
	{
		return Sort_SaleThenName;
	}
	return Sort_SaleThenPrice;
}

void Menus_Init()
{
	Categories_Init();

	RegConsoleCmd("sm_buy", Command_Shop, "Open the item shop: sm_shop [name]");
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (StrContains(map, "rp_") == -1)
	{
		// legacy: sm_shop is left to the roleplay mod on rp_ maps
		RegConsoleCmd("sm_shop", Command_Shop, "Open the item shop: sm_shop [name]");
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
		char typed[STORE_SEARCH_LEN];
		if (Menus_TypedText(args, typed, sizeof(typed)))
		{
			Menus_Search(client, typed); // "!buy rocket"
			return Plugin_Handled;
		}
		float started = GetEngineTime();
		Menus_ShowMain(client);
		TitanPerf_Log("shop", "cache", started);
	}
	return Plugin_Handled;
}

void Menus_ShowMain(int client)
{
	g_bItemFromCart[client] = false;
	char wallet[32];
	Store_FormatWallet(Store_GetCredits(client), wallet, sizeof(wallet));
	Menu menu = new Menu(Menus_MainHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "%T\n%T", "Shop title", client, "Shop wallet", client, wallet);
	Store_AddItem(menu, client, "Browse", "Shop browse");
	Store_AddItem(menu, client, "Sale", "Shop sale");
	Store_AddItem(menu, client, "Hot", "Shop hot");
	Store_AddItem(menu, client, "New", "Shop newest");
	Store_AddItem(menu, client, "Search", "Shop search");
	Store_AddItem(menu, client, "Cart", "Shop cart");
	Store_AddItem(menu, client, "Web", "Shop website");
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
			Cart_OpenFromShop(client);
		}
		else if (StrEqual(key, "Web"))
		{
			Web_Open(client, "Shop page title", "/shop");
		}
		else if (StrEqual(key, "Browse"))
		{
			g_iBrowsePage[client] = 0;
			Menus_ShowBrowse(client);
		}
		else if (StrEqual(key, "Search"))
		{
			Menus_SearchAsk(client);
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

/** Start of a group's key in the Browse menu, before its name. */
#define BROWSE_GROUP "group:"
#define BROWSE_GROUP_LEN 6

/** The groups of the categories, or the categories of `group` (#1972). A category without a group stands between the groups. */
void Menus_ShowBrowse(int client, const char[] group = "")
{
	char wallet[32], title[96];
	Store_FormatWallet(Store_GetCredits(client), wallet, sizeof(wallet));
	Categories_Title(client, group, title, sizeof(title));
	Menu menu = new Menu(Menus_BrowseHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "%s\n%T\n \n", title, "Shop wallet", client, wallet);
	ShopCategory cat;
	char key[CATEGORY_LEN + BROWSE_GROUP_LEN], last[CATEGORY_LEN];
	for (int i = 0; i < Categories_Count(); i++)
	{
		Categories_GetAt(i, cat);
		if (StrEqual(cat.group, group))
		{
			menu.AddItem(cat.type, cat.label);
		}
		else if (group[0] == '\0' && !StrEqual(cat.group, last))
		{
			FormatEx(key, sizeof(key), BROWSE_GROUP ... "%s", cat.group);
			menu.AddItem(key, cat.group);
		}
		strcopy(last, sizeof(last), cat.group);
	}
	if (menu.ItemCount == 0 && group[0] != '\0')
	{
		delete menu; // the site has other groups since
		g_iBrowsePage[client] = 0;
		Menus_ShowBrowse(client);
		return;
	}
	strcopy(g_sBrowseGroup[client], sizeof(g_sBrowseGroup[]), group);
	menu.ExitBackButton = true;
	if (g_iBrowsePage[client] >= menu.ItemCount)
	{
		g_iBrowsePage[client] = 0;
	}
	menu.DisplayAt(client, g_iBrowsePage[client], MENU_TIME_FOREVER);
}

public int Menus_BrowseHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char key[CATEGORY_LEN + BROWSE_GROUP_LEN];
		menu.GetItem(param, key, sizeof(key));
		if (StrContains(key, BROWSE_GROUP) == 0)
		{
			g_iBrowsePage[client] = 0;
			Menus_ShowBrowse(client, key[BROWSE_GROUP_LEN]);
			return 0;
		}
		g_iPage[client] = 0;
		g_iBrowsePage[client] = menu.Selection;
		Menus_ShowCategory(client, key);
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		if (g_sBrowseGroup[client][0] != '\0')
		{
			g_iBrowsePage[client] = 0;
			Menus_ShowBrowse(client); // from a group back to all of them
		}
		else
		{
			Menus_ShowMain(client);
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/* ------------------------------ item lists -------------------------------- */

/** Sort catalog indexes by item name (the order of a search). */
void Menus_SortByName(ArrayList list)
{
	s_SortMode = Sort_Name;
	list.SortCustom(Menus_Compare);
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
			// Credits first, then gems (#233).
			return a.cur != b.cur ? a.cur - b.cur : a.price - b.price;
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

/** The ready sorted list of `key` (owned by s_Lists), or null. */
static ArrayList Menus_CachedList(const char[] key)
{
	if (s_Lists == null)
	{
		s_Lists = new StringMap();
	}
	if (s_iListsVersion != g_iCatalogVersion)
	{
		// Indexes of an older catalog point at other items now.
		StringMapSnapshot snap = s_Lists.Snapshot();
		char name[CATEGORY_LEN];
		ArrayList old;
		for (int i = 0; i < snap.Length; i++)
		{
			snap.GetKey(i, name, sizeof(name));
			if (s_Lists.GetValue(name, old))
			{
				delete old;
			}
		}
		delete snap;
		s_Lists.Clear();
		s_iListsVersion = g_iCatalogVersion;
	}
	ArrayList list = null;
	s_Lists.GetValue(key, list);
	return list;
}

bool Menus_CatalogReady(int client)
{
	return Catalog_Count() > 0;
}

static void Menus_OpenList(int client, any data)
{
	Menus_Back(client);
}

/**
 * Open a list: "Hot", "Sale", "New", "Search" or a Browse category key.
 * `hits`: what a search found already (closed here); null looks it up.
 */
void Menus_ShowCategory(int client, const char[] key, ArrayList hits = null)
{
	float started = GetEngineTime();
	g_bItemFromCart[client] = false;
	strcopy(g_sCategory[client], sizeof(g_sCategory[]), key);
	char title[160];
	if (!Menus_CatalogReady(client))
	{
		// Only before the very first sync of a plugin start with no local copy: the list opens when it lands.
		Catalog_Sync();
		FormatEx(title, sizeof(title), "%T", "Shop loading", client);
		Titan_LoadingUntil(client, Menus_CatalogReady, Menus_OpenList, 0, title);
		Titan_LoadingRetry(client, Menus_OpenList); // asks for the catalog again
		TitanPerf_Log("shop-page", "api", started);
		return;
	}

	int limit = 0;
	ShopCategory cat;
	bool category = false;
	if (StrEqual(key, "Hot"))
	{
		FormatEx(title, sizeof(title), "%T", "List hot", client);
		s_SortMode = Sort_Sold;
		limit = 10;
	}
	else if (StrEqual(key, "Sale"))
	{
		FormatEx(title, sizeof(title), "%T", "List sale", client);
		s_SortMode = Sort_Sale;
	}
	else if (StrEqual(key, "New"))
	{
		FormatEx(title, sizeof(title), "%T", "List newest", client);
		s_SortMode = Sort_Newest;
		limit = 100;
	}
	else if (StrEqual(key, "Search"))
	{
		FormatEx(title, sizeof(title), "%T", "List search", client, g_sSearch[client]);
	}
	else if (Categories_Find(key, cat))
	{
		category = true;
		FormatEx(title, sizeof(title), "%T", "List category", client, cat.label);
		s_SortMode = Menus_SortOf(cat.type);
	}
	else
	{
		Titan_PrintToChat(client, "%t", "List failed");
		return;
	}

	// A search is per player; every other list is the same for everyone.
	bool search = StrEqual(key, "Search");
	CatalogItem item;
	ArrayList list = hits;
	if (list == null)
	{
		list = search ? Menus_SearchHits(g_sSearch[client]) : Menus_CachedList(key);
	}
	if (list == null)
	{
		list = new ArrayList();
		for (int i = 0; i < Catalog_Count(); i++)
		{
			Catalog_GetAt(i, item);
			bool match;
			if (StrEqual(key, "Sale"))
			{
				match = item.sale > 0.0;
			}
			else if (category)
			{
				// As the website shop: the item's type is the category.
				match = StrEqual(item.type, cat.type);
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
		s_Lists.SetValue(key, list);
	}

	Menu menu = new Menu(Menus_ListHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "%s\n \n", title);
	char line[192], display[160], price[40];
	int count = limit > 0 && list.Length > limit ? limit : list.Length;
	for (int i = 0; i < count; i++)
	{
		Catalog_GetAt(list.Get(i), item);
		Store_DisplayName(item.quality, item.name, display, sizeof(display));
		Store_PriceText(client, item.cur, Store_UnitPrice(item), price, sizeof(price));
		if (item.sale > 0.0)
		{
			Format(line, sizeof(line), FIT_NAME ... " [%s] (-%.0f%%)", display, price, item.sale * 100.0);
		}
		else
		{
			Format(line, sizeof(line), FIT_NAME ... " [%s]", display, price);
		}
		menu.AddItem(item.id, line);
	}
	if (search)
	{
		delete list;
	}
	if (menu.ItemCount == 0)
	{
		Store_AddItem(menu, client, "", StrEqual(key, "Sale") ? "List no sale" : "List empty", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	Titan_FitMenu(menu, "shop list");
	if (g_iPage[client] >= menu.ItemCount)
	{
		g_iPage[client] = 0; // the list got shorter since
	}
	menu.DisplayAt(client, g_iPage[client], MENU_TIME_FOREVER);
	TitanPerf_Log("shop-page", "cache", started);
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
		ShopCategory cat;
		if (Categories_Find(g_sCategory[client], cat))
		{
			Menus_ShowBrowse(client, cat.group);
		}
		else
		{
			Menus_ShowMain(client); // Hot, On Sale, Newest and a search open from the main menu
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/** Back from the item panel or a purchase: the list or the cart the player came from. */
void Menus_Back(int client)
{
	if (g_bItemFromCart[client])
	{
		g_bItemFromCart[client] = false;
		Cart_BackToItem(client);
		return;
	}
	if (g_sCategory[client][0] == '\0')
	{
		Menus_ShowMain(client);
		return;
	}
	char key[CATEGORY_LEN];
	strcopy(key, sizeof(key), g_sCategory[client]);
	Menus_ShowCategory(client, key);
}
