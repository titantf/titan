// titan-items: results of the item actions (titan-items/actions.sp). Every
// resolved event reaches TitanAPI_OnEventResult: the inventory cache hears of
// it first (InvCache_OnEventResult); an action answered at the press is matched
// by event id and kept or rolled back; delete, sell, preset and reroll are
// confirmed or refused here; a store.use of the inspect panel consumes a copy.

static void Actions_ResultString(JSONObject result, const char[] key, char[] out, int maxlen)
{
	out[0] = '\0';
	if (result != null && result.HasKey(key))
	{
		result.GetString(key, out, maxlen);
	}
}

/** Player-facing text of a rejection code. */
static void Actions_FailureText(const char[] type, const char[] code, char[] out, int maxlen)
{
	if (StrEqual(code, "FAVOURITE"))
	{
		Format(out, maxlen, "You cannot %s favourited items.", StrEqual(type, TITAN_EV_ITEMS_SELL) ? "sell" : "delete");
	}
	else if (StrEqual(code, "ITEM_NOT_FOUND") || StrEqual(code, "ITEM_GONE"))
	{
		strcopy(out, maxlen, "The item does not exist or is no longer in your inventory.");
	}
	else if (StrEqual(code, "NOT_SELLABLE"))
	{
		strcopy(out, maxlen, "The shop does not buy back this item.");
	}
	else if (StrEqual(code, "NOT_DELETABLE"))
	{
		strcopy(out, maxlen, "Badges, medals, bounty heads, pets, awarded titles and rewards you earned can't be deleted.");
	}
	else if (StrEqual(code, "PRICE_CHANGED"))
	{
		strcopy(out, maxlen, "The sell price has changed. Please try again.");
	}
	else if (StrEqual(code, "WRONG_SLOT") || StrEqual(code, "NOT_EQUIPPABLE") || StrEqual(code, "INVALID_SLOT"))
	{
		strcopy(out, maxlen, "This item cannot be equipped in that slot.");
	}
	else if (StrEqual(code, "NOT_RANDOM"))
	{
		strcopy(out, maxlen, "This slot can't be random. Pick an item for it.");
	}
	else if (StrEqual(code, "PRESET_NOT_FOUND"))
	{
		strcopy(out, maxlen, "You have no preset with that name. Pick one here.");
	}
	else if (StrEqual(code, "RATE_LIMITED"))
	{
		strcopy(out, maxlen, "You are doing that too fast.");
	}
	else if (StrEqual(code, "FORBIDDEN_TYPE"))
	{
		strcopy(out, maxlen, "This server cannot do that.");
	}
	else if (StrEqual(code, "ITEM_WRAPPED"))
	{
		strcopy(out, maxlen, "This is a wrapped present. Unwrap it in your inventory on the website first.");
	}
	else if (StrEqual(code, "ITEM_BROKEN"))
	{
		strcopy(out, maxlen, "This weapon is broken. It stays in your inventory, but cannot be used, sold or deleted.");
	}
	else
	{
		LogMessage("Inventory: %s was refused with %s", type, code);
		strcopy(out, maxlen, "That did not work. Please try again later.");
	}
}

/** One copy less of the item the answer names: another one may be selected by now. */
static void Actions_ItemGone(int client, JSONObject result)
{
	char inventoryId[ITEM_ID_LEN];
	Actions_ResultString(result, "inventoryId", inventoryId, sizeof(inventoryId));
	InvCache_Edit(client, Edit_Consume, inventoryId);
}

static void Actions_OnSuccess(int client, const char[] type, JSONObject result)
{
	char text[256];
	if (StrEqual(type, TITAN_EV_ITEMS_DELETE))
	{
		Items_Hud(client, false, "Item Deleted.");
		PrintToChat(client, "%s Item deleted.", CHAT_TAG);
		Actions_ItemGone(client, result); // the list below is drawn from memory
		Backpack_ProcessPrevious(client);
	}
	else if (StrEqual(type, TITAN_EV_ITEMS_SELL))
	{
		int payout = result != null && result.HasKey("payoutCents") ? result.GetInt("payoutCents") : 0;
		char money[32];
		Titan_FormatCredits(payout, money, sizeof(money));
		Format(text, sizeof(text), "Item Sold (+%s).", money);
		// The list opens at once: a panel here would be replaced unread.
		Items_Hud(client, false, text);
		PrintToChat(client, "%s %s", CHAT_TAG, text);
		Actions_ItemGone(client, result);
		Backpack_ProcessPrevious(client);
	}
	else if (StrEqual(type, TITAN_EV_ITEMS_PRESET_SET))
	{
		g_Menu[client].announceRefresh = true;
		g_Menu[client].announcePreset = true;
		Actions_ResultString(result, "name", text, sizeof(text));
		LogMessage("Loadout preset: %L picked \"%s\" (%d)", client, text,
			result != null && result.HasKey("preset") ? result.GetInt("preset") : -1);
	}
	else if (StrEqual(type, TITAN_EV_ITEMS_LOADOUT_REROLL) && g_Menu[client].announceRefresh)
	{
		// Read the loadout after the roll (a read at the press could predate it).
		TitanAPI_RefreshPlayer(client, "loadout");
	}
}

/** The server applied an equip: write the slot it chose and the item as it shows it (text items). */
static void Actions_AdoptEquip(int client, PendingAction act, JSONObject result)
{
	char slot[SLOT_KEY_LEN];
	Actions_ResultString(result, "slot", slot, sizeof(slot));
	if (slot[0] == '\0' || Slots_IndexOf(slot) < 0)
	{
		return;
	}
	if (act.slot[0] != '\0' && !StrEqual(act.slot, slot))
	{
		// Shown in another slot than the server chose: that slot gets its item back.
		Slots_Patch(client, act.slot, act.prevRandom, act.prevName, act.prevQuality, act.prevRef, act.prevFn, act.prevType, false);
	}
	char name[ITEM_NAME_LEN];
	char quality[32];
	char itemRef[ITEM_ID_LEN];
	char itemFn[ITEM_FN_LEN];
	char itemType[ITEM_TYPE_LEN];
	Actions_ResultString(result, "name", name, sizeof(name));
	Actions_ResultString(result, "quality", quality, sizeof(quality));
	Actions_ResultString(result, "itemRef", itemRef, sizeof(itemRef));
	Actions_ResultString(result, "function", itemFn, sizeof(itemFn));
	Actions_ResultString(result, "type", itemType, sizeof(itemType));
	bool random = result.HasKey("random") && result.GetBool("random");
	SlotContent before;
	Slots_Read(client, slot, before);
	// The result names the item only: the copy's effect is known while it is the selected one (#1724).
	bool selected = !random && StrEqual(g_Selected[client].inventoryId, act.inventoryId);
	char effect[ITEM_EFFECT_LEN];
	if (selected)
	{
		strcopy(effect, sizeof(effect), g_Selected[client].unusual);
	}
	Slots_Patch(client, slot, random, name, quality, itemRef, itemFn, itemType, true, effect);
	if (!random && !StrEqual(act.slot, slot))
	{
		Actions_Replaced(client, before.itemRef, itemRef); // the copy the server put aside
		if (selected)
		{
			strcopy(g_Selected[client].equippedSlot, sizeof(g_Selected[].equippedSlot), slot);
		}
		InvCache_Edit(client, Edit_Worn, act.inventoryId, true, slot);
	}
}

/** Undo what a refused action showed at the press. */
static void Actions_Rollback(int client, PendingAction act)
{
	bool selected = act.inventoryId[0] != '\0' && StrEqual(g_Selected[client].inventoryId, act.inventoryId);
	if (StrEqual(act.type, TITAN_EV_ITEMS_FAVOURITE))
	{
		if (selected)
		{
			g_Selected[client].favourite = act.favourite;
		}
		InvCache_Edit(client, Edit_Favourite, act.inventoryId, act.favourite);
	}
	else if (StrEqual(act.type, TITAN_EV_ITEMS_UNEQUIP_ALL))
	{
		TitanAPI_RefreshPlayer(client, "loadout"); // 76 slots: read them back instead
	}
	else
	{
		if (act.slot[0] != '\0')
		{
			Slots_Patch(client, act.slot, act.prevRandom, act.prevName, act.prevQuality, act.prevRef, act.prevFn, act.prevType);
		}
		if (StrEqual(act.type, TITAN_EV_ITEMS_EQUIP))
		{
			Actions_Unmark(client, act.itemRef);
		}
		if (act.prevRef[0] != '\0')
		{
			InvCache_Edit(client, Edit_Equipped, act.prevRef, true, act.slot);
		}
		if (selected)
		{
			strcopy(g_Selected[client].equippedSlot, sizeof(g_Selected[].equippedSlot), act.selectedSlot);
		}
		// Several presses on one slot may have overlapped: the server's loadout settles it.
		TitanAPI_RefreshPlayer(client, "loadout");
	}
	InvCache_Invalidate(client);
}

/** Legacy failure line (HUD and chat) of a refused or lost event. */
static void Actions_ShowFailure(int client, const char[] type, TitanEventStatus status, const char[] code)
{
	char text[192];
	if (status == TitanEvent_Expired)
	{
		strcopy(text, sizeof(text), "The request timed out. Nothing was changed or charged.");
	}
	else if (status == TitanEvent_Offline || status == TitanEvent_Dropped)
	{
		strcopy(text, sizeof(text), "Service temporarily unavailable. Please try again later.");
	}
	else
	{
		Actions_FailureText(type, code, text, sizeof(text));
	}
	Items_Hud(client, true, text);
	PrintToChat(client, "%s %s", CHAT_TAG, text);
}

/** The result of an action shown at the press: applied = done; else roll back and say so. */
static void Actions_OnPendingResult(int client, PendingAction act, bool applied, TitanEventStatus status,
	const char[] code, JSONObject result)
{
	bool loadout = StrEqual(act.type, TITAN_EV_ITEMS_UNEQUIP_ALL);
	if (applied)
	{
		if (StrEqual(act.type, TITAN_EV_ITEMS_EQUIP) && result != null)
		{
			Actions_AdoptEquip(client, act, result);
		}
		if (!StrEqual(act.type, TITAN_EV_ITEMS_FAVOURITE))
		{
			TitanPerf_Log(loadout ? "loadout" : "equip", "bg", act.pressedAt);
		}
		return;
	}
	Actions_Rollback(client, act);
	Actions_ShowFailure(client, act.type, status, code);
	if (g_Menu[client].inspectOpen && act.inventoryId[0] != '\0' && StrEqual(g_Selected[client].inventoryId, act.inventoryId))
	{
		Inspect_Panel(client);
	}
	else if (loadout)
	{
		Loadout_Menu(client);
	}
}

/** store.use (titan-store) of an item used here: one copy less; a chest's roll timed and its contents shown. */
static void Actions_OnUseResult(int client, bool applied, JSONObject result)
{
	ChestOpen_OnResult(client, applied, result);
	float since = g_Menu[client].useSince;
	if (since == 0.0)
	{
		return;
	}
	g_Menu[client].useSince = 0.0;
	if (GetEngineTime() - since > USE_RESULT_SECONDS)
	{
		return; // not the result of that press
	}
	if (g_Menu[client].useChest)
	{
		TitanPerf_Log("chestopen", "api", since); // "chest" is the chest list (invcache.sp)
		ChestOffer_OnChestResult(client, applied);
	}
	if (applied && g_Menu[client].usedId[0] != '\0')
	{
		InvCache_Edit(client, Edit_Consume, g_Menu[client].usedId);
	}
	g_Menu[client].usedId[0] = '\0';
}

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
	TitanEventStatus status, const char[] code, JSONObject result)
{
	InvCache_OnEventResult(type, steamId64, status);
	if (status == TitanEvent_Retry || !g_bApi)
	{
		return;
	}
	if (StrContains(type, "items.pet.") == 0) // food and names of pets: pets_tf2 answers those
	{
		return;
	}
	if (StrContains(type, "items.stray.") == 0) // and the stray pets
	{
		return;
	}
	bool use = StrEqual(type, TITAN_EV_STORE_USE);
	if (!use && (StrContains(type, "items.") != 0 || StrEqual(type, TITAN_EV_ITEMS_TRADE_LINK)))
	{
		return;
	}
	// Taken before the player check: an entry never outlives its result.
	PendingAction act;
	bool pending = Actions_TakePending(eventId, act);
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	if (!Items_IsHuman(client))
	{
		return;
	}
	bool applied = status == TitanEvent_Applied || status == TitanEvent_Duplicate;
	if (use)
	{
		Actions_OnUseResult(client, applied, result);
		return;
	}
	if (StrEqual(type, TITAN_EV_ITEMS_LOADOUT_MOMENT))
	{
		Moments_OnResult(client, applied, result);
		return;
	}
	if (pending)
	{
		if (act.userId == GetClientUserId(client))
		{
			Actions_OnPendingResult(client, act, applied, status, code, result);
		}
		return;
	}
	if (StrEqual(type, TITAN_EV_ITEMS_EQUIP) || StrEqual(type, TITAN_EV_ITEMS_UNEQUIP)
		|| StrEqual(type, TITAN_EV_ITEMS_UNEQUIP_ALL) || StrEqual(type, TITAN_EV_ITEMS_FAVOURITE))
	{
		return; // shown at its press, which this plugin no longer knows (reload): the section settles it
	}
	// A new preset waits on for the loadout section; a reroll shows no panel.
	if (!StrEqual(type, TITAN_EV_ITEMS_LOADOUT_REROLL) && !(applied && StrEqual(type, TITAN_EV_ITEMS_PRESET_SET)))
	{
		Titan_HideLoading(client);
		g_Menu[client].awaitLoadout = false; // refused: no loadout menu follows
	}
	if (applied)
	{
		Actions_OnSuccess(client, type, result);
		return;
	}
	if (StrEqual(type, TITAN_EV_ITEMS_LOADOUT_REROLL))
	{
		// Not applied: the next load of this session rolls again.
		g_Menu[client].rolledSession[0] = '\0';
		if (!g_Menu[client].announceRefresh)
		{
			return;
		}
		g_Menu[client].announceRefresh = false;
	}
	Actions_ShowFailure(client, type, status, code);
	if (StrEqual(code, "PRESET_NOT_FOUND"))
	{
		Presets_Menu(client);
		return;
	}
	if (g_Selected[client].inventoryId[0] != '\0'
		&& (StrEqual(type, TITAN_EV_ITEMS_DELETE) || StrEqual(type, TITAN_EV_ITEMS_SELL)))
	{
		Inspect_Open(client, g_Selected[client].inventoryId);
	}
}
