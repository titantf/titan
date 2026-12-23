// titan-items: the inspect panel itself (legacy titan/item/inventory/inspect.sp):
// drawing it for the selected item (titan-items/inspect.sp reads it) with the
// buttons its type allows, and answering its keys. Each key is mapped to its
// action while the panel is drawn (g_InspectKeys).
// The name and text are wrapped (titan/common/wrap, #1104); a text longer than
// the panel has room for is shown in pages, key 7 turns them.

/**
 * Bytes the panel needs besides its title and text: the spacers, the line end
 * of the text, the longest set of action keys ("Use", "Unfavourite",
 * "Delete", "Possible contents"), "[More text n/n]", "[< Inventory]", "[> Sell]" and
 * "[Close]" (SourceMod draws a key as "->N. label\n").
 */
#define INSPECT_TAIL_BYTES 140

static const char g_EquippableTypes[][] =
{
	"Badge", "Name Tag", "Name Dye", "Chat Dye", "Battle Call", "Medic Cry", "Taunt Reaction",
	"Trail", "REM", "Dispenser Theme", "Spawn Music", "Upgrade Station Music", "Charge Reaction", "Ubercharge Reaction", "Death Cry",
	"Death Ragdoll"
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

static void Inspect_Key(Panel panel, int client, int &key, const char[] label, InspectAction action, int style = ITEMDRAW_DEFAULT)
{
	panel.DrawItem(label, style);
	key++;
	if (key < sizeof(g_InspectKeys[]))
	{
		g_InspectKeys[client][key] = action;
	}
}

/** The Delete key; a badge or a medal has none, it can never be deleted (#1469). */
static void Inspect_DeleteKey(Panel panel, int client, int &key)
{
	if (!Inspect_TypeContains(client, "Badge") && !Inspect_TypeContains(client, "Medal"))
	{
		Inspect_Key(panel, client, key, "Delete", Action_Delete);
	}
}

void Inspect_Panel(int client)
{
	for (int i = 0; i < sizeof(g_InspectKeys[]); i++)
	{
		g_InspectKeys[client][i] = Action_None;
	}
	char title[512], kind[96], typeName[64];
	TitanItems_TypeName(g_Selected[client].type, typeName, sizeof(typeName));
	// TF2 style "Level 42 Trail" when the copy has a level.
	if (g_Selected[client].level > 0)
	{
		Format(kind, sizeof(kind), "Level %d %s", g_Selected[client].level, typeName);
	}
	else
	{
		strcopy(kind, sizeof(kind), typeName);
	}
	Format(title, sizeof(title), "%s%s %s\n%s", g_Selected[client].favourite ? "★" : "", g_Selected[client].quality, g_Selected[client].name, kind);
	Titan_RemoveHexColors(title, sizeof(title));
	Titan_WrapText(title, title, sizeof(title));
	char text[512];
	int pages = Inspect_TextPage(client, TITAN_PANEL_BYTES - (strlen(title) + 1) - INSPECT_TAIL_BYTES, text, sizeof(text));

	Panel panel = new Panel();
	Titan_PanelTitle(panel, title);
	int key = 0;
	Inspect_Key(panel, client, key, " ", Action_None, ITEMDRAW_SPACER);
	if (text[0] != '\0')
	{
		panel.DrawText(text);
	}
	Inspect_Key(panel, client, key, " ", Action_None, ITEMDRAW_SPACER);

	char favourite[16];
	strcopy(favourite, sizeof(favourite), g_Selected[client].favourite ? "Unfavourite" : "Favourite");
	bool equipped = Ragdolls_Selected(client) ? Ragdolls_InSlot(client) : g_Selected[client].equippedSlot[0] != '\0';
	bool usable = Inspect_TypeContains(client, "Emote") || Inspect_TypeContains(client, "Consumable");
	InspectAction use = Inspect_TypeContains(client, "Emote") ? Action_Emote : Action_Use;
	InspectAction toggle = equipped ? Action_Unequip : Action_Equip;
	char toggleLabel[16];
	strcopy(toggleLabel, sizeof(toggleLabel), equipped ? "Unequip" : "Equip");

	if (StrEqual(g_Selected[client].type, PAINT_CAN_TYPE))
	{
		Inspect_Key(panel, client, key, "Use", Action_Paint);
		Inspect_Key(panel, client, key, favourite, Action_Favourite);
		Inspect_DeleteKey(panel, client, key);
	}
	else if (usable)
	{
		Inspect_Key(panel, client, key, "Use", use);
		Inspect_Key(panel, client, key, favourite, Action_Favourite);
		Inspect_Key(panel, client, key, toggleLabel, toggle);
		Inspect_DeleteKey(panel, client, key);
	}
	else if (equipped || Inspect_IsEquippableType(client) || g_Selected[client].equippable)
	{
		Inspect_Key(panel, client, key, toggleLabel, toggle);
		Inspect_Key(panel, client, key, favourite, Action_Favourite);
		Inspect_DeleteKey(panel, client, key);
	}
	else if (StrEqual(g_Selected[client].type, "Miscellaneous"))
	{
		Inspect_Key(panel, client, key, "Use", Action_Use);
		Inspect_Key(panel, client, key, favourite, Action_Favourite);
		Inspect_DeleteKey(panel, client, key);
	}
	else if (StrEqual(g_Selected[client].type, "Weapon"))
	{
		Inspect_Key(panel, client, key, "Draw", Action_Draw);
		Inspect_Key(panel, client, key, favourite, Action_Favourite);
		Inspect_DeleteKey(panel, client, key);
	}
	else
	{
		Inspect_Key(panel, client, key, favourite, Action_Favourite);
		Inspect_DeleteKey(panel, client, key);
	}
	if (key < 6 && Contents_IsChest(client))
	{
		Inspect_Key(panel, client, key, "Possible contents", Action_Contents);
	}
	panel.DrawText(" ");
	while (key < 6)
	{
		Inspect_Key(panel, client, key, " ", Action_None, ITEMDRAW_NOTEXT);
	}
	if (pages > 1)
	{
		char more[32];
		Format(more, sizeof(more), "[More text %d/%d]", g_Menu[client].textPage + 1, pages);
		Inspect_Key(panel, client, key, more, Action_More, ITEMDRAW_CONTROL);
	}
	else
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
	// After Send: the panel it replaces is cancelled inside the call.
	g_Menu[client].inspectOpen = true;
}

/**
 * Page g_Menu[client].textPage of the selected item's description and its
 * type's explanation, wrapped, when a page holds `bytes` bytes. Returns the
 * number of pages (0 without a text).
 */
int Inspect_TextPage(int client, int bytes, char[] page, int maxlen)
{
	char text[1600];
	strcopy(text, sizeof(text), g_Selected[client].description);
	if (g_Selected[client].explanation[0] != '\0')
	{
		if (text[0] != '\0')
		{
			StrCat(text, sizeof(text), "\n \n");
		}
		StrCat(text, sizeof(text), g_Selected[client].explanation);
	}
	Titan_WrapText(text, text, sizeof(text));
	int shown = g_Menu[client].textPage;
	int pages = Titan_TextPage(text, bytes, shown, page, maxlen);
	g_Menu[client].textPage = shown;
	return pages;
}

public int Inspect_PanelHandler(Menu menu, MenuAction action, int client, int key)
{
	if ((action == MenuAction_Select || action == MenuAction_Cancel) && client > 0 && client <= MaxClients)
	{
		g_Menu[client].inspectOpen = false; // replaced, closed or answered: no redraw behind
	}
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
		case Action_Paint:
		{
			Paint_Use(client);
		}
		case Action_Contents:
		{
			Contents_Open(client, 0);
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
		// Equip, unequip and favourite answer at once (titan-items/actions.sp).
		case Action_Equip:
		{
			// A consumable asks which slot (#1316), unless the loadout is filling one.
			if (Inspect_TypeContains(client, "Consumable") && g_Menu[client].region[0] == '\0')
			{
				Actions_EquipSlotMenu(client);
			}
			// A Death Ragdoll asks too: your own body, your kills or both (#1485).
			else if (Ragdolls_Selected(client) && g_Menu[client].region[0] == '\0')
			{
				Ragdolls_EquipMenu(client);
			}
			else
			{
				Actions_Equip(client);
			}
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
				Items_Loading(client);
				Actions_Delete(client);
			}
		}
		case Action_Back:
		{
			Backpack_ProcessPrevious(client);
		}
		case Action_More:
		{
			g_Menu[client].textPage++; // past the last page: back to the first
			Inspect_Panel(client);
		}
		case Action_Sell:
		{
			g_Menu[client].textPage = 0;
			if (g_Selected[client].detailed)
			{
				Sell_Panel(client);
			}
			else
			{
				// The panel came from the cached row: the sell price is not known yet.
				Items_Loading(client);
				Inspect_Fetch(client, g_Selected[client].inventoryId, INSPECT_SELL, Items_RequestData(client), GetEngineTime());
			}
		}
	}
	return 0;
}

/** "Use" of consumables and miscellaneous items belongs to the store plugins. */
static void Inspect_Use(int client)
{
	float startedAt = GetEngineTime();
	bool chest = StrContains(g_Selected[client].itemFn, "chest", false) != -1
		&& StrContains(g_Selected[client].itemFn, "fragment", false) == -1;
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
		return;
	}
	// titan-store answered at once ("Opening Chest..", its own double-press guard)
	// and sends store.use: its result consumes the copy here and ends the roll timing.
	if (g_Menu[client].useSince == 0.0 || startedAt - g_Menu[client].useSince > USE_RESULT_SECONDS)
	{
		g_Menu[client].useSince = startedAt;
		g_Menu[client].useChest = chest;
		strcopy(g_Menu[client].usedId, sizeof(g_Menu[].usedId), g_Selected[client].inventoryId);
	}
	if (chest)
	{
		TitanPerf_Log("chest", "cache", startedAt);
	}
}

/** TitanItems_GetUsedItem: the item open in the inspect panel (its "Use" is being answered, #1316). */
public any Native_GetUsedItem(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client < 1 || client > MaxClients || g_Selected[client].inventoryId[0] == '\0')
	{
		return false;
	}
	SetNativeString(2, g_Selected[client].name, GetNativeCell(3));
	SetNativeString(4, g_Selected[client].quality, GetNativeCell(5));
	return true;
}
