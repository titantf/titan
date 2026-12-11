// titan-items: the item inspect panel (legacy titan/item/inventory/inspect.sp).
// One inventory row comes from GET /players/:id/inventory/:inventoryId. The
// panel keys are mapped to actions while it is drawn, so the buttons always do
// what they say (the legacy panel and its callback disagreed for some types).

static const char g_EquippableTypes[][] =
{
	"Badge", "Name Tag", "Name Dye", "Chat Dye", "Battle Call", "Medic Cry", "Taunt Reaction",
	"Trail", "REM", "Dispenser Theme", "Charge Reaction", "Ubercharge Reaction", "Death Cry"
};

static bool Inspect_TypeContains(int client, const char[] needle)
{
	return StrContains(g_Selected[client].type, needle) != -1;
}

static bool Inspect_IsEquippableType(int client)
{
	for (int i = 0; i < sizeof(g_EquippableTypes); i++)
	{
		if (Inspect_TypeContains(client, g_EquippableTypes[i]))
		{
			return true;
		}
	}
	return false;
}

/** Open the inspect panel of an owned inventory row. */
void Inspect_Open(int client, const char[] inventoryId)
{
	char suffix[64];
	Format(suffix, sizeof(suffix), "/inventory/%s", inventoryId);
	char path[128];
	if (!Items_PlayerPath(client, suffix, path, sizeof(path)))
	{
		Items_Unavailable(client);
		return;
	}
	Items_Loading(client);
	TitanAPI_Get(path, null, Inspect_OnDetail, Items_RequestData(client));
}

/** Legacy Inv_CreateItem(..., bSearchItemId = true): inspect the first owned copy of an item. */
void Inspect_OpenByRef(int client, const char[] itemRef)
{
	char path[96];
	if (!Items_PlayerPath(client, "/inventory", path, sizeof(path)))
	{
		Items_Unavailable(client);
		return;
	}
	Items_Loading(client);
	StringMap query = new StringMap();
	query.SetString("itemId", itemRef);
	query.SetString("limit", "1");
	TitanAPI_Get(path, query, Inspect_OnFirstCopy, Items_RequestData(client));
	delete query;
}

public void Inspect_OnFirstCopy(int status, JSON body, const char[] error, any data)
{
	int client = Items_RequestClient(data);
	if (client == 0)
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Items_Unavailable(client);
		return;
	}
	JSONArray rows = view_as<JSONArray>(view_as<JSONObject>(body).Get("items"));
	if (rows == null || rows.Length == 0)
	{
		delete rows;
		// The equipped item is no longer owned: offer the slot's item list instead.
		Backpack_Open(client, View_Type, g_Menu[client].filter);
		return;
	}
	JSONObject row = view_as<JSONObject>(rows.Get(0));
	char id[ITEM_ID_LEN];
	row.GetString("inventoryId", id, sizeof(id));
	delete row;
	delete rows;
	Inspect_Open(client, id);
}

public void Inspect_OnDetail(int status, JSON body, const char[] error, any data)
{
	int client = Items_RequestClient(data);
	if (client == 0)
	{
		return;
	}
	if (status == 404)
	{
		PrintToChat(client, "%s The item does not exist or is no longer in your inventory.", CHAT_TAG);
		Backpack_ProcessPrevious(client);
		return;
	}
	if (status != 200 || body == null)
	{
		Items_Unavailable(client);
		return;
	}
	JSONObject obj = view_as<JSONObject>(body);
	SelectedItem item;
	obj.GetString("inventoryId", item.inventoryId, sizeof(item.inventoryId));
	obj.GetString("itemRef", item.itemRef, sizeof(item.itemRef));
	obj.GetString("name", item.name, sizeof(item.name));
	obj.GetString("quality", item.quality, sizeof(item.quality));
	obj.GetString("type", item.type, sizeof(item.type));
	obj.GetString("function", item.itemFn, sizeof(item.itemFn));
	obj.GetString("description", item.description, sizeof(item.description));
	item.favourite = obj.GetBool("favourite");
	item.sellable = obj.GetBool("sellable");
	item.sellPriceCents = obj.GetInt("sellPriceCents");
	item.priceCents = obj.GetInt("priceCents");
	item.count = obj.GetInt("count");
	// Optional keys: the copy's server-rolled level and the shared type text.
	item.level = obj.HasKey("level") ? obj.GetInt("level") : 0;
	if (obj.HasKey("typeExplanation"))
	{
		obj.GetString("typeExplanation", item.explanation, sizeof(item.explanation));
	}
	JSONArray equipped = view_as<JSONArray>(obj.Get("equippedSlots"));
	if (equipped != null && equipped.Length > 0)
	{
		equipped.GetString(0, item.equippedSlot, sizeof(item.equippedSlot));
	}
	delete equipped;
	JSONArray fits = view_as<JSONArray>(obj.Get("equipSlots"));
	item.equippable = fits != null && fits.Length > 0;
	delete fits;
	g_Selected[client] = item;

	Preview_Show(client);
	Inspect_Panel(client);
}

static void Inspect_Key(Panel panel, int client, int &key, const char[] label, InspectAction action, int style = ITEMDRAW_DEFAULT)
{
	panel.DrawItem(label, style);
	key++;
	if (key < sizeof(g_InspectKeys[]))
	{
		g_InspectKeys[client][key] = action;
	}
}

static void Inspect_Panel(int client)
{
	for (int i = 0; i < sizeof(g_InspectKeys[]); i++)
	{
		g_InspectKeys[client][i] = Action_None;
	}
	char title[512], kind[96];
	// TF2 style "Level 42 Trail" when the copy has a level.
	if (g_Selected[client].level > 0)
	{
		Format(kind, sizeof(kind), "Level %d %s", g_Selected[client].level, g_Selected[client].type);
	}
	else
	{
		strcopy(kind, sizeof(kind), g_Selected[client].type);
	}
	Format(title, sizeof(title), "%s%s %s\n%s", g_Selected[client].favourite ? "★" : "", g_Selected[client].quality, g_Selected[client].name, kind);
	Titan_RemoveHexColors(title, sizeof(title));

	Panel panel = new Panel();
	panel.SetTitle(title);
	int key = 0;
	Inspect_Key(panel, client, key, " ", Action_None, ITEMDRAW_SPACER);
	panel.DrawText(g_Selected[client].description);
	if (g_Selected[client].explanation[0] != '\0')
	{
		panel.DrawText(" ");
		panel.DrawText(g_Selected[client].explanation);
	}
	Inspect_Key(panel, client, key, " ", Action_None, ITEMDRAW_SPACER);

	char favourite[16];
	strcopy(favourite, sizeof(favourite), g_Selected[client].favourite ? "Unfavourite" : "Favourite");
	bool equipped = g_Selected[client].equippedSlot[0] != '\0';
	bool usable = Inspect_TypeContains(client, "Emote") || Inspect_TypeContains(client, "Consumable");
	InspectAction use = Inspect_TypeContains(client, "Emote") ? Action_Emote : Action_Use;
	InspectAction toggle = equipped ? Action_Unequip : Action_Equip;
	char toggleLabel[16];
	strcopy(toggleLabel, sizeof(toggleLabel), equipped ? "Unequip" : "Equip");

	if (usable)
	{
		Inspect_Key(panel, client, key, "Use", use);
		Inspect_Key(panel, client, key, favourite, Action_Favourite);
		Inspect_Key(panel, client, key, toggleLabel, toggle);
		Inspect_Key(panel, client, key, "Delete", Action_Delete);
	}
	else if (equipped || Inspect_IsEquippableType(client) || g_Selected[client].equippable)
	{
		Inspect_Key(panel, client, key, toggleLabel, toggle);
		Inspect_Key(panel, client, key, favourite, Action_Favourite);
		Inspect_Key(panel, client, key, "Delete", Action_Delete);
	}
	else if (StrEqual(g_Selected[client].type, "Miscellaneous"))
	{
		Inspect_Key(panel, client, key, "Use", Action_Use);
		Inspect_Key(panel, client, key, favourite, Action_Favourite);
		Inspect_Key(panel, client, key, "Delete", Action_Delete);
	}
	else if (StrEqual(g_Selected[client].type, "Weapon"))
	{
		Inspect_Key(panel, client, key, "Draw", Action_Draw);
		Inspect_Key(panel, client, key, favourite, Action_Favourite);
		Inspect_Key(panel, client, key, "Delete", Action_Delete);
	}
	else
	{
		Inspect_Key(panel, client, key, favourite, Action_Favourite);
		Inspect_Key(panel, client, key, "Delete", Action_Delete);
	}
	panel.DrawText(" ");
	while (key < 7)
	{
		Inspect_Key(panel, client, key, " ", Action_None, ITEMDRAW_NOTEXT);
	}
	if (g_Menu[client].fromLoadout)
	{
		Inspect_Key(panel, client, key, "[< Loadout]", Action_Back, ITEMDRAW_CONTROL);
		Inspect_Key(panel, client, key, " ", Action_None, ITEMDRAW_NOTEXT);
	}
	else
	{
		Inspect_Key(panel, client, key, "[< Inventory]", Action_Back, ITEMDRAW_CONTROL);
		Inspect_Key(panel, client, key, "[> Sell]", Action_Sell, ITEMDRAW_CONTROL);
	}
	Inspect_Key(panel, client, key, "[Close]", Action_Close, ITEMDRAW_CONTROL);
	panel.Send(client, Inspect_PanelHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Inspect_PanelHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Items_IsHuman(client) || key < 1 || key >= sizeof(g_InspectKeys[]))
	{
		return 0;
	}
	switch (g_InspectKeys[client][key])
	{
		case Action_Use:
		{
			Inspect_Use(client);
		}
		case Action_Emote:
		{
			if (g_bEffects)
			{
				TitanEffects_Emote(client, g_Selected[client].itemFn);
			}
			Backpack_ProcessPrevious(client);
		}
		case Action_Draw:
		{
			if (g_bEffects)
			{
				TitanEffects_DrawWeapon(client, g_Selected[client].itemFn);
			}
			Backpack_ProcessPrevious(client);
		}
		case Action_Equip:
		{
			Actions_Equip(client);
		}
		case Action_Unequip:
		{
			Actions_Unequip(client, g_Menu[client].fromLoadout && g_Menu[client].region[0] != '\0'
				? g_Menu[client].region : g_Selected[client].equippedSlot);
		}
		case Action_Favourite:
		{
			Actions_Favourite(client);
		}
		case Action_Delete:
		{
			if (g_Selected[client].favourite)
			{
				Items_Hud(client, true, "You cannot delete favourited items.");
				PrintToChat(client, "%s You cannot delete favourited items.", CHAT_TAG);
				Inspect_Panel(client);
			}
			else
			{
				Actions_Delete(client);
			}
		}
		case Action_Back:
		{
			Backpack_ProcessPrevious(client);
		}
		case Action_Sell:
		{
			Sell_Panel(client);
		}
	}
	return 0;
}

/** "Use" of consumables and miscellaneous items belongs to the store plugins. */
static void Inspect_Use(int client)
{
	Action result = Plugin_Continue;
	Call_StartForward(g_fwdItemUse);
	Call_PushCell(client);
	Call_PushString(g_Selected[client].inventoryId);
	Call_PushString(g_Selected[client].itemRef);
	Call_PushString(g_Selected[client].type);
	Call_PushString(g_Selected[client].itemFn);
	Call_Finish(result);
	if (result < Plugin_Handled)
	{
		PrintToChat(client, "%s This item cannot be used right now.", CHAT_TAG);
		Inspect_Panel(client);
	}
}
