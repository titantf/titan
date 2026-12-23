// titan-items: item actions as game events (legacy titan/item/inventory/
// {delete,favourite,sell,equip,unequip}.sp, titan/item/loadout/function.sp).
// Every action is an `items.*` event through titan-api; its outcome arrives in
// TitanAPI_OnEventResult (persistent forward, titan-items/actions_results.sp).
//
// Equip, unequip, random slots, unequip-all and favourite are answered at the
// press (#41): the loadout slot is written locally (TitanAPI_PatchLocal, the
// refreshed `loadout` section replaces it), the cached backpack rows are
// edited and the legacy confirmation shows at once. The event goes out behind;
// a refusal rolls the local change back and says why. Delete and sell move
// value and still wait for the server.

/** Actions answered at the press whose result has not arrived (oldest dropped first). */
#define ACTIONS_MAX_PENDING 64

enum struct PendingAction
{
	char eventId[80];
	int userId;
	char type[32];
	float pressedAt;
	/** The item of the inspect panel at the press. */
	char inventoryId[ITEM_ID_LEN];
	char itemRef[ITEM_ID_LEN];
	char selectedSlot[SLOT_KEY_LEN];
	bool favourite;
	/** The loadout slot written locally ("" = none) and what it held before. */
	char slot[SLOT_KEY_LEN];
	bool prevRandom;
	char prevName[ITEM_NAME_LEN];
	char prevQuality[32];
	char prevRef[ITEM_ID_LEN];
	char prevFn[ITEM_FN_LEN];
	char prevType[ITEM_TYPE_LEN];
}

static ArrayList s_Pending;

static bool Actions_Emit(int client, const char[] type, JSONObject payload, TitanEmitFlags flags)
{
	bool ok = g_bApi && TitanAPI_Emit(client, type, payload, flags);
	delete payload;
	if (!ok)
	{
		Items_Unavailable(client);
		return false;
	}
	// A player is looking at a menu: do not wait for the 5 s batch timer.
	TitanAPI_FlushNow();
	return true;
}

/** The press, before any local change: the selected item and what `slot` holds. */
static void Actions_Remember(int client, PendingAction act, const char[] slot)
{
	act.pressedAt = GetEngineTime();
	strcopy(act.inventoryId, sizeof(act.inventoryId), g_Selected[client].inventoryId);
	strcopy(act.itemRef, sizeof(act.itemRef), g_Selected[client].itemRef);
	strcopy(act.selectedSlot, sizeof(act.selectedSlot), g_Selected[client].equippedSlot);
	act.favourite = g_Selected[client].favourite;
	strcopy(act.slot, sizeof(act.slot), slot);
	SlotContent before;
	Slots_Read(client, slot, before);
	act.prevRandom = before.random;
	strcopy(act.prevName, sizeof(act.prevName), before.name);
	strcopy(act.prevQuality, sizeof(act.prevQuality), before.quality);
	strcopy(act.prevRef, sizeof(act.prevRef), before.itemRef);
	strcopy(act.prevFn, sizeof(act.prevFn), before.itemFn);
	strcopy(act.prevType, sizeof(act.prevType), before.type);
}

/** Emit an action that is shown at once: nobody waits, its result is matched by event id. */
static bool Actions_EmitPending(int client, const char[] type, JSONObject payload, TitanEmitFlags flags, PendingAction act)
{
	bool ok = g_bApi && TitanAPI_EmitEx(client, type, payload, flags, act.eventId, sizeof(act.eventId));
	delete payload;
	if (!ok)
	{
		Items_Unavailable(client);
		return false;
	}
	// Applied soon, so the refreshed section reaches the other plugins soon.
	TitanAPI_FlushNow();
	act.userId = GetClientUserId(client);
	strcopy(act.type, sizeof(act.type), type);
	if (s_Pending == null)
	{
		s_Pending = new ArrayList(sizeof(PendingAction));
	}
	if (s_Pending.Length >= ACTIONS_MAX_PENDING)
	{
		s_Pending.Erase(0);
	}
	s_Pending.PushArray(act);
	return true;
}

/** Remove and return the pending action of a result; false when the result is of no press here. */
bool Actions_TakePending(const char[] eventId, PendingAction act)
{
	if (s_Pending == null || eventId[0] == '\0')
	{
		return false;
	}
	for (int i = 0; i < s_Pending.Length; i++)
	{
		s_Pending.GetArray(i, act);
		if (StrEqual(act.eventId, eventId))
		{
			s_Pending.Erase(i);
			return true;
		}
	}
	return false;
}

/** The function a slot shows: text items need the owner's effective text (the detail has it). */
static void Actions_SlotFunction(int client, const char[] slot, char[] out, int maxlen)
{
	if (Slots_IsTextSlot(slot) && !g_Selected[client].detailed)
	{
		out[0] = '\0'; // nothing shows until the server's text arrives
		return;
	}
	strcopy(out, maxlen, g_Selected[client].itemFn);
}

/** An item left a slot: the backpack's ✔ goes unless another slot still holds it. */
void Actions_Unmark(int client, const char[] itemRef)
{
	if (itemRef[0] != '\0' && !Slots_HoldsRef(client, itemRef))
	{
		InvCache_Edit(client, Edit_Equipped, itemRef, false);
	}
}

/** Legacy equip confirmation. */
static void Actions_EquipText(const char[] itemType, const char[] quality, const char[] name, char[] text, int maxlen)
{
	if (StrContains(itemType, "Emote") != -1)
	{
		Format(text, maxlen, "Equipped %s %s.\nWhile equipped, type /emote to access\nyour emotes.", quality, name);
	}
	else if (StrContains(itemType, "Battle Call") != -1)
	{
		Format(text, maxlen, "Equipped %s %s.\nWhile equipped, type /bc to access\nyour battle cries.", quality, name);
	}
	else if (StrContains(itemType, "Consumable") != -1)
	{
		Format(text, maxlen, "Equipped %s %s.\nWhile equipped, type /consumable to activate\nyour consumable.", quality, name);
	}
	else
	{
		Format(text, maxlen, "Equipped %s %s.", quality, name);
	}
	Titan_RemoveHexColors(text, maxlen);
}

bool Actions_Delete(int client)
{
	JSONObject p = new JSONObject();
	p.SetString("inventoryId", g_Selected[client].inventoryId);
	return Actions_Emit(client, TITAN_EV_ITEMS_DELETE, p, TITAN_EV_ITEMS_DELETE_FLAGS);
}

/** Favourite toggles at once; the panel is redrawn with the new state. */
bool Actions_Favourite(int client)
{
	PendingAction act;
	Actions_Remember(client, act, "");
	bool favourite = !g_Selected[client].favourite;
	JSONObject p = new JSONObject();
	p.SetString("inventoryId", g_Selected[client].inventoryId);
	p.SetBool("favourite", favourite);
	if (!Actions_EmitPending(client, TITAN_EV_ITEMS_FAVOURITE, p, TITAN_EV_ITEMS_FAVOURITE_FLAGS, act))
	{
		return false;
	}
	g_Selected[client].favourite = favourite;
	InvCache_Edit(client, Edit_Favourite, g_Selected[client].inventoryId, favourite);
	Items_Hud(client, false, favourite ? "Item Favourited." : "Item Unfavourited.");
	PrintToChat(client, "%s Item %s.", CHAT_TAG, favourite ? "favourited" : "unfavourited");
	Inspect_Panel(client);
	return true;
}

bool Actions_Sell(int client)
{
	JSONObject p = new JSONObject();
	p.SetString("inventoryId", g_Selected[client].inventoryId);
	p.SetInt("expectedPayoutCents", g_Selected[client].sellPriceCents);
	return Actions_Emit(client, TITAN_EV_ITEMS_SELL, p, TITAN_EV_ITEMS_SELL_FLAGS);
}

/**
 * Equip the selected item into `chosen` (a slot key picked in the consumable
 * slot menu), else into the loadout slot being filled, if any. The slot is
 * written at once when it is known: one of those, or the only slot of the
 * type. Otherwise the server picks it and the result writes it. `last` false:
 * another slot follows at once, and that one shows the confirmation.
 */
bool Actions_Equip(int client, const char[] chosen = "", bool last = true)
{
	char slot[SLOT_KEY_LEN];
	bool named = chosen[0] != '\0' || g_Menu[client].region[0] != '\0';
	if (chosen[0] != '\0')
	{
		strcopy(slot, sizeof(slot), chosen);
	}
	else if (named)
	{
		strcopy(slot, sizeof(slot), g_Menu[client].region);
	}
	else
	{
		Slots_SingleSlotOf(g_Selected[client].type, slot, sizeof(slot));
	}
	PendingAction act;
	Actions_Remember(client, act, slot);
	JSONObject p = new JSONObject();
	p.SetString("inventoryId", g_Selected[client].inventoryId);
	if (named)
	{
		p.SetString("slot", slot);
	}
	if (!Actions_EmitPending(client, TITAN_EV_ITEMS_EQUIP, p, TITAN_EV_ITEMS_EQUIP_FLAGS, act))
	{
		return false;
	}
	if (slot[0] != '\0')
	{
		char itemFn[ITEM_FN_LEN];
		Actions_SlotFunction(client, slot, itemFn, sizeof(itemFn));
		Slots_Patch(client, slot, false, g_Selected[client].name, g_Selected[client].quality,
			g_Selected[client].itemRef, itemFn, g_Selected[client].type);
		Actions_Unmark(client, act.prevRef);
		strcopy(g_Selected[client].equippedSlot, sizeof(g_Selected[].equippedSlot), slot);
	}
	InvCache_Edit(client, Edit_Equipped, g_Selected[client].itemRef, true, slot);

	char text[256];
	Actions_EquipText(g_Selected[client].type, g_Selected[client].quality, g_Selected[client].name, text, sizeof(text));
	if (last)
	{
		Actions_Flash(client, text, 2);
		Actions_ReopenLater(client, 2.0);
	}
	TitanPerf_Log("equip", "cache", act.pressedAt);
	return true;
}

/** Consumable slots the Equip menu lists: "consumable1".."consumable8" (titan-items/slots.sp). */
#define ACTIONS_CONSUMABLE_SLOTS 8

/** What a slot holds, for a menu row or a log line: its name, "Random Item" or `empty`. */
void Actions_SlotHolds(int client, const char[] key, const char[] empty, char[] out, int maxlen)
{
	SlotContent content;
	Slots_Read(client, key, content);
	if (content.random)
	{
		strcopy(out, maxlen, "Random Item");
	}
	else if (content.name[0] != '\0')
	{
		strcopy(out, maxlen, content.name);
		Titan_RemoveHexColors(out, maxlen);
	}
	else
	{
		strcopy(out, maxlen, empty);
	}
}

/**
 * Equip of a consumable from the inventory (#1316): a second menu lists each
 * consumable slot and what it holds now; the item goes into the slot picked,
 * replacing what was there. Back returns to the item, Exit closes.
 */
void Actions_EquipSlotMenu(int client)
{
	char text[192];
	Format(text, sizeof(text), "Equip %s %s in which slot?", g_Selected[client].quality, g_Selected[client].name);
	Titan_RemoveHexColors(text, sizeof(text));
	Menu menu = new Menu(Actions_EquipSlotHandler, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, text);
	char key[SLOT_KEY_LEN], holds[ITEM_NAME_LEN], info[SLOT_KEY_LEN + ITEM_ID_LEN];
	for (int n = 1; n <= ACTIONS_CONSUMABLE_SLOTS; n++)
	{
		FormatEx(key, sizeof(key), "consumable%d", n);
		Actions_SlotHolds(client, key, "(empty)", holds, sizeof(holds));
		FormatEx(text, sizeof(text), "Slot %d: %s", n, holds);
		// The item travels with the row: a panel opened since must not be equipped.
		FormatEx(info, sizeof(info), "%s|%s", key, g_Selected[client].inventoryId);
		menu.AddItem(info, text);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Actions_EquipSlotHandler(Menu menu, MenuAction action, int client, int item)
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
		char info[SLOT_KEY_LEN + ITEM_ID_LEN], key[SLOT_KEY_LEN];
		menu.GetItem(item, info, sizeof(info));
		int bar = SplitString(info, "|", key, sizeof(key));
		if (bar == -1 || !StrEqual(info[bar], g_Selected[client].inventoryId))
		{
			PrintToChat(client, "%s That item is no longer selected: open it again to equip it.", CHAT_TAG);
			return 0;
		}
		int n = StringToInt(key[10]); // after "consumable"
		char before[ITEM_NAME_LEN], name[ITEM_NAME_LEN];
		Actions_SlotHolds(client, key, "nothing", before, sizeof(before));
		strcopy(name, sizeof(name), g_Selected[client].name);
		Titan_RemoveHexColors(name, sizeof(name));
		if (Actions_Equip(client, key))
		{
			LogMessage("Inventory Equip: %L equipped %s (%s) in slot %d, replacing %s", client, name,
				g_Selected[client].itemFn, n, before);
		}
		else
		{
			LogMessage("Inventory Equip: %L could not equip %s (%s) in slot %d: the API is unavailable", client, name,
				g_Selected[client].itemFn, n);
		}
	}
	return 0;
}

/** Set the loadout slot being filled to "random from favourites" (rolled by the server). */
bool Actions_EquipRandom(int client)
{
	if (g_Menu[client].region[0] == '\0')
	{
		return false;
	}
	PendingAction act;
	Actions_Remember(client, act, g_Menu[client].region);
	// No item of the backpack goes in: a refusal must not touch the selected one.
	act.inventoryId[0] = '\0';
	act.itemRef[0] = '\0';
	JSONObject p = new JSONObject();
	p.SetBool("random", true);
	p.SetString("slot", g_Menu[client].region);
	if (!Actions_EmitPending(client, TITAN_EV_ITEMS_EQUIP, p, TITAN_EV_ITEMS_EQUIP_FLAGS, act))
	{
		return false;
	}
	Slots_Patch(client, act.slot, true, "", "", "", "", ""); // "[↻]" until the roll arrives
	Actions_Unmark(client, act.prevRef);
	Actions_Flash(client, "Equipped Random Item.", 2);
	Actions_ReopenLater(client, 2.0);
	TitanPerf_Log("equip", "cache", act.pressedAt);
	return true;
}

/** Empty `slot`; `last` as in Actions_Equip. */
bool Actions_Unequip(int client, const char[] slot, bool last = true)
{
	PendingAction act;
	Actions_Remember(client, act, slot);
	JSONObject p = new JSONObject();
	p.SetString("slot", slot);
	if (!Actions_EmitPending(client, TITAN_EV_ITEMS_UNEQUIP, p, TITAN_EV_ITEMS_UNEQUIP_FLAGS, act))
	{
		return false;
	}
	if (slot[0] != '\0')
	{
		Slots_Patch(client, slot, false, "", "", "", "", "");
	}
	Actions_Unmark(client, act.prevRef[0] != '\0' ? act.prevRef : g_Selected[client].itemRef);
	if (StrEqual(g_Selected[client].equippedSlot, slot))
	{
		g_Selected[client].equippedSlot[0] = '\0';
	}
	char text[256];
	Format(text, sizeof(text), "Unequipped %s %s.", g_Selected[client].quality, g_Selected[client].name);
	Titan_RemoveHexColors(text, sizeof(text));
	if (last)
	{
		Actions_Flash(client, text, 1);
		Actions_ReopenLater(client, 0.7);
	}
	TitanPerf_Log("equip", "cache", act.pressedAt);
	return true;
}

/** Empty every slot of the active preset; the loadout panel shows it at once. */
bool Actions_UnequipAll(int client)
{
	PendingAction act;
	Actions_Remember(client, act, "");
	JSONObject p = new JSONObject();
	p.SetInt("preset", g_iPreset[client]);
	if (!Actions_EmitPending(client, TITAN_EV_ITEMS_UNEQUIP_ALL, p, TITAN_EV_ITEMS_UNEQUIP_ALL_FLAGS, act))
	{
		return false;
	}
	Slots_ClearAll(client);
	InvCache_Edit(client, Edit_UnequipAll, "");
	g_Selected[client].equippedSlot[0] = '\0';
	PrintToChat(client, "%s Unequipped all loadout slots for this preset.", CHAT_TAG);
	Loadout_Menu(client);
	TitanPerf_Log("loadout", "cache", act.pressedAt);
	return true;
}

bool Actions_SetPreset(int client, int preset)
{
	JSONObject p = new JSONObject();
	p.SetInt("preset", preset);
	g_Menu[client].waitSince = GetEngineTime();
	return Actions_Emit(client, TITAN_EV_ITEMS_PRESET_SET, p, TITAN_EV_ITEMS_PRESET_SET_FLAGS);
}

bool Actions_Reroll(int client)
{
	g_Menu[client].waitSince = GetEngineTime();
	return Actions_Emit(client, TITAN_EV_ITEMS_LOADOUT_REROLL, new JSONObject(), TITAN_EV_ITEMS_LOADOUT_REROLL_FLAGS);
}

/** Legacy one-line confirmation panel (Handler_DoNothing). */
void Actions_Flash(int client, const char[] text, int seconds)
{
	Panel panel = new Panel();
	panel.DrawText(text);
	panel.Send(client, Items_PanelNothing, seconds);
	delete panel;
}

public int Items_PanelNothing(Menu menu, MenuAction action, int param1, int param2)
{
	return 0;
}

/** Legacy Timer_Loadout / Timer_Inventory: back to where the player came from. */
static void Actions_ReopenLater(int client, float delay)
{
	CreateTimer(delay, Timer_ActionsReopen, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_ActionsReopen(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return Plugin_Stop;
	}
	if (g_Menu[client].fromLoadout)
	{
		g_Menu[client].fromLoadout = false;
		g_Menu[client].region[0] = '\0';
		Loadout_Menu(client);
	}
	else
	{
		Backpack_Open(client, View_All, "");
	}
	return Plugin_Stop;
}
