// titan-items: "Possible contents" of a chest in the inspect panel (#125).
// GET /catalog/chests/:itemRef/contents gives the items the chest can give,
// with their rarity and chance, from the pool the opening draws from. The rows
// only inform; Back returns to the previous part of the list, then to the panel.

/** Rows of one read; "[More...]" on the last of them reads the next. */
#define CONTENTS_PAGE_SIZE "40"
/** The list is the same for every player and changes only with the catalog. */
#define CONTENTS_CACHE_SECONDS 3600
#define CONTENTS_FRESH_SECONDS 300

/** Part of the list the player asked for last (from 0). */
static int g_iContentsPage[MAXPLAYERS + 1];

/** The selected item is a chest that Use opens (a supply drop fragment is not). */
bool Contents_IsChest(int client)
{
	return (StrEqual(g_Selected[client].itemFn, "Chest") || StrContains(g_Selected[client].itemFn, "Chest_") == 0)
		&& StrContains(g_Selected[client].itemFn, "fragment", false) == -1;
}

/** Read part `page` of the selected chest's contents and show it. */
void Contents_Open(int client, int page)
{
	if (!g_bApi)
	{
		Items_Unavailable(client);
		return;
	}
	g_iContentsPage[client] = page;
	char path[96], number[12];
	Format(path, sizeof(path), "/catalog/chests/%s/contents", g_Selected[client].itemRef);
	IntToString(page, number, sizeof(number));
	Items_Loading(client);
	StringMap query = new StringMap();
	query.SetString("limit", CONTENTS_PAGE_SIZE);
	query.SetString("page", number);
	TitanAPI_Get(path, query, Contents_OnPage, Items_RequestData(client), CONTENTS_CACHE_SECONDS, 0, CONTENTS_FRESH_SECONDS);
	delete query;
}

public void Contents_OnPage(int status, JSON body, const char[] error, any data)
{
	int client = Items_RequestClient(data);
	if (client == 0 || !Titan_HideLoading(client))
	{
		return;
	}
	if (status == 400 || status == 404)
	{
		PrintToChat(client, "%s The contents of this item are not known.", CHAT_TAG);
		Inspect_Panel(client);
		return;
	}
	if (status != 200 || body == null)
	{
		Items_Unavailable(client);
		return;
	}
	Contents_Menu(client, view_as<JSONObject>(body));
}

static void Contents_Menu(int client, JSONObject body)
{
	int pages = body.GetInt("pages");
	int listed = body.GetInt("listed");
	int total = body.GetInt("total");
	char label[ITEM_NAME_LEN + 32], size[48];
	Items_Label(g_Selected[client].quality, g_Selected[client].name, label, sizeof(label));
	// A very large pool is listed in part.
	if (listed < total)
	{
		Format(size, sizeof(size), "%d of %d items", listed, total);
	}
	else
	{
		Format(size, sizeof(size), "%d %s", total, total == 1 ? "item" : "items");
	}

	Menu menu = new Menu(Contents_Handler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	// #1449: the chance of a title from this chest to come out Unusual.
	char unusual[48];
	if (body.HasKey("unusual") && body.GetString("unusual", unusual, sizeof(unusual)))
	{
		Format(unusual, sizeof(unusual), "\nTitles: %s to be Unusual", unusual);
	}
	else
	{
		unusual[0] = '\0';
	}
	Titan_MenuTitle(menu, "Backpack -> Possible contents\n%s: %s%s\n \n", label, size, unusual);
	JSONArray rows = view_as<JSONArray>(body.Get("items"));
	int count = rows == null ? 0 : rows.Length;
	char name[ITEM_NAME_LEN], quality[32], chance[16], display[256];
	for (int i = 0; i < count; i++)
	{
		JSONObject row = view_as<JSONObject>(rows.Get(i));
		row.GetString("n", name, sizeof(name));
		row.GetString("q", quality, sizeof(quality));
		row.GetString("c", chance, sizeof(chance));
		delete row;
		Items_Label(quality, name, display, sizeof(display));
		Format(display, sizeof(display), "%s [%s]", display, chance);
		menu.AddItem("", display, ITEMDRAW_DISABLED);
	}
	delete rows;
	if (count == 0)
	{
		menu.AddItem("", "Empty.", ITEMDRAW_DISABLED);
	}
	if (g_iContentsPage[client] + 1 < pages)
	{
		menu.AddItem("#more", "[More...]");
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Contents_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Items_IsHuman(client))
	{
		if (g_iContentsPage[client] > 0)
		{
			Contents_Open(client, g_iContentsPage[client] - 1);
		}
		else
		{
			Inspect_Panel(client);
		}
	}
	else if (action == MenuAction_Select && Items_IsHuman(client))
	{
		Contents_Open(client, g_iContentsPage[client] + 1); // "[More...]" is the only row to pick
	}
	return 0;
}
