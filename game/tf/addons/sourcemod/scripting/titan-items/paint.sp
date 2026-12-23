// titan-items: Paint Cans used in game (#1357). "Use" on a Paint Can in the
// inspect panel lists the player's name tags and titles (two inventory reads,
// type "Name Tag" then "Player Title"); the one picked is painted through the
// game route POST /paint {steamId, itemId, canId}: the server checks both
// copies, uses up the can and writes the paint, which replaces the item's
// colour in the snapshot (a name tag's `function`/`gradient`, the profile's
// title colour/gradient). The player's loadout and profile are then read
// again, so titan-chat reprints the tag and titan-hud recolours the title over
// the head, and the "Paint Color: ..." line is printed. Painting again
// replaces the colour. The Custom Paint Can takes any colour or gradient,
// which is picked on the site: it opens the inventory there instead.
// The rules without game state are in paint-pure.sp.

#define PAINT_ROUTE "/paint"
#define PAINT_TARGETS_MAX 200

enum struct PaintTarget
{
	char inventoryId[ITEM_ID_LEN];
	char label[ITEM_NAME_LEN];
}

/** The name tags and titles read for the open Paint Can menu. */
static ArrayList s_PaintTargets[MAXPLAYERS + 1];
/** The can being used: its inventory id and name, and the item being painted. */
static char s_PaintCanId[MAXPLAYERS + 1][ITEM_ID_LEN];
static char s_PaintCanName[MAXPLAYERS + 1][ITEM_NAME_LEN];
static char s_PaintLabel[MAXPLAYERS + 1][ITEM_NAME_LEN];

void Paint_OnClientDisconnect(int client)
{
	delete s_PaintTargets[client];
	s_PaintCanId[client][0] = '\0';
}

/** Read one paintable type of the player's backpack; `callback` gets the page. */
static bool Paint_Read(int client, const char[] type, TitanHttpCallback callback)
{
	char path[96];
	if (!Items_PlayerPath(client, "/inventory", path, sizeof(path)))
	{
		return false;
	}
	StringMap query = new StringMap();
	query.SetString("type", type);
	query.SetString("limit", INVENTORY_PAGE_SIZE);
	TitanAPI_Get(path, query, callback, Items_RequestData(client));
	delete query;
	return true;
}

/** "Use" of a Paint Can (inspect panel): the Custom Paint Can opens the site, a preset lists what it can paint. */
void Paint_Use(int client)
{
	char canName[ITEM_NAME_LEN];
	strcopy(canName, sizeof(canName), g_Selected[client].name);
	Titan_RemoveHexColors(canName, sizeof(canName));
	if (Paint_IsCustom(g_Selected[client].itemFn))
	{
		PrintToChat(client, "%s The %s takes any colour or gradient: pick yours on titan.tf (Inventory, use the can there).",
			CHAT_TAG, canName);
		Items_OpenWeb(client, "Custom Paint", "/inventory");
		return;
	}
	strcopy(s_PaintCanId[client], sizeof(s_PaintCanId[]), g_Selected[client].inventoryId);
	strcopy(s_PaintCanName[client], sizeof(s_PaintCanName[]), canName);
	delete s_PaintTargets[client];
	s_PaintTargets[client] = new ArrayList(sizeof(PaintTarget));
	if (!Paint_Read(client, "Name Tag", Paint_OnTags))
	{
		Items_Unavailable(client);
		return;
	}
	Items_Loading(client);
}

/** Add the paintable rows of an inventory page to the player's list. */
static void Paint_AddRows(int client, JSON body)
{
	if (body == null || s_PaintTargets[client] == null || !view_as<JSONObject>(body).HasKey("items"))
	{
		return;
	}
	JSONArray rows = view_as<JSONArray>(view_as<JSONObject>(body).Get("items"));
	if (rows == null)
	{
		return;
	}
	char type[ITEM_TYPE_LEN], name[ITEM_NAME_LEN];
	PaintTarget target;
	for (int i = 0; i < rows.Length && s_PaintTargets[client].Length < PAINT_TARGETS_MAX; i++)
	{
		JSONObject row = view_as<JSONObject>(rows.Get(i));
		row.GetString("type", type, sizeof(type));
		if (Paint_IsTarget(type))
		{
			row.GetString("inventoryId", target.inventoryId, sizeof(target.inventoryId));
			row.GetString("name", name, sizeof(name));
			Titan_RemoveHexColors(name, sizeof(name));
			Paint_TargetLabel(type, name, target.label, sizeof(target.label));
			s_PaintTargets[client].PushArray(target);
		}
		delete row;
	}
	delete rows;
}

public void Paint_OnTags(int status, JSON body, const char[] error, any data)
{
	int client = Items_RequestClient(data);
	if (client == 0)
	{
		return;
	}
	if (status != 200)
	{
		Titan_HideLoading(client);
		Items_Unavailable(client);
		return;
	}
	Paint_AddRows(client, body);
	if (!Paint_Read(client, PAINT_TITLE_TYPE, Paint_OnTitles))
	{
		Titan_HideLoading(client);
		Items_Unavailable(client);
	}
}

public void Paint_OnTitles(int status, JSON body, const char[] error, any data)
{
	int client = Items_RequestClient(data);
	if (client == 0 || !Titan_HideLoading(client))
	{
		return;
	}
	if (status != 200)
	{
		Items_Unavailable(client);
		return;
	}
	Paint_AddRows(client, body);
	Paint_Menu(client);
}

/** The name tags and titles the can may paint; a row carries the item and the can. */
static void Paint_Menu(int client)
{
	if (s_PaintTargets[client] == null || s_PaintTargets[client].Length == 0)
	{
		PrintToChat(client, "%s You have no name tags or titles to paint.", CHAT_TAG);
		Inspect_Panel(client);
		return;
	}
	Menu menu = new Menu(Paint_MenuHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "Use %s on which item?\nPainting again replaces the colour.", s_PaintCanName[client]);
	char info[2 * ITEM_ID_LEN + 2];
	PaintTarget target;
	for (int i = 0; i < s_PaintTargets[client].Length; i++)
	{
		s_PaintTargets[client].GetArray(i, target);
		FormatEx(info, sizeof(info), "%s|%s", target.inventoryId, s_PaintCanId[client]);
		menu.AddItem(info, target.label);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Paint_MenuHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && Items_IsHuman(client))
	{
		Inspect_Panel(client);
	}
	else if (action == MenuAction_Select && Items_IsHuman(client))
	{
		char info[2 * ITEM_ID_LEN + 2], targetId[ITEM_ID_LEN], label[ITEM_NAME_LEN];
		menu.GetItem(item, info, sizeof(info), _, label, sizeof(label));
		int bar = SplitString(info, "|", targetId, sizeof(targetId));
		if (bar == -1)
		{
			return 0;
		}
		Paint_Send(client, targetId, info[bar], label);
	}
	return 0;
}

/** POST /paint for `targetId` with the can `canId`; the answer arrives in Paint_OnPainted. */
static void Paint_Send(int client, const char[] targetId, const char[] canId, const char[] label)
{
	char steamId[24];
	if (!g_bApi || GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") != FeatureStatus_Available
		|| !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Items_Unavailable(client);
		return;
	}
	strcopy(s_PaintLabel[client], sizeof(s_PaintLabel[]), label);
	JSONObject body = new JSONObject();
	body.SetString("steamId", steamId);
	body.SetString("itemId", targetId);
	body.SetString("canId", canId);
	TitanAPI_Post(PAINT_ROUTE, body, Paint_OnPainted, GetClientUserId(client));
	delete body;
	Items_Loading(client);
}

/** The server's reason in an error answer ({ error: { message } }), "" when none. */
static void Paint_ErrorText(JSON body, char[] out, int maxlen)
{
	out[0] = '\0';
	if (body == null || !view_as<JSONObject>(body).HasKey("error"))
	{
		return;
	}
	JSONObject err = view_as<JSONObject>(view_as<JSONObject>(body).Get("error"));
	if (err == null)
	{
		return;
	}
	if (!err.GetString("message", out, maxlen))
	{
		out[0] = '\0';
	}
	delete err;
	TitanAPI_SanitizeRemoteText(out, maxlen);
}

public void Paint_OnPainted(int status, JSON body, const char[] error, any data)
{
	int client = GetClientOfUserId(data);
	if (client == 0)
	{
		return;
	}
	Titan_HideLoading(client);
	if (status < 200 || status >= 300)
	{
		char reason[192];
		Paint_ErrorText(body, reason, sizeof(reason));
		if (status == 0 && !StrEqual(error, "offline"))
		{
			// No answer: the server may have painted it. Read the item again instead of guessing.
			PrintToChat(client, "%s The server did not answer in time. Check %s in a moment before you paint it again.", CHAT_TAG, s_PaintLabel[client]);
			TitanAPI_RefreshPlayer(client, "loadout,profile,inventory");
			InvCache_Invalidate(client);
		}
		else if (status == 0 || reason[0] == '\0')
		{
			PrintToChat(client, "%s Could not paint %s right now. Please try again later.", CHAT_TAG, s_PaintLabel[client]);
		}
		else
		{
			PrintToChat(client, "%s Could not paint %s: %s", CHAT_TAG, s_PaintLabel[client], reason);
		}
		LogMessage("Paint: %L could not paint %s with %s (HTTP %d)", client, s_PaintLabel[client], s_PaintCanName[client], status);
		return;
	}
	char line[160];
	line[0] = '\0';
	if (body != null && view_as<JSONObject>(body).HasKey("line") && view_as<JSONObject>(body).GetString("line", line, sizeof(line)))
	{
		TitanAPI_SanitizeRemoteText(line, sizeof(line));
	}
	if (line[0] == '\0')
	{
		Paint_FallbackLine(s_PaintCanName[client], line, sizeof(line));
	}
	PrintToChat(client, "%s Painted %s. %s", CHAT_TAG, s_PaintLabel[client], line);
	Items_Hud(client, false, line);
	LogMessage("Paint: %L painted %s with %s (%s)", client, s_PaintLabel[client], s_PaintCanName[client], line);
	// The new colour: titan-chat and titan-hud reload on the refreshed sections; the can is used up.
	TitanAPI_RefreshPlayer(client, "loadout,profile,inventory");
	InvCache_Invalidate(client);
	s_PaintCanId[client][0] = '\0';
}
