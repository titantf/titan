// titan-store: purchases and the website cart (legacy titan/item/shop/
// purchase.sp + cart.sp). The server prices, debits and grants
// (`store.purchase`, immediate, refused while offline); the plugin only shows
// "processing", then the outcome from TitanAPI_OnEventResult, and offers to
// equip the new item (`items.equip`, cross-domain emitter allowed by §13).
// #41: a purchase the live wallet cannot cover is refused at once; otherwise the
// wallet shown is lowered locally (PatchLocal) until the result settles it, and
// raised back when the server refused (nothing was charged).

#define ITEMS_EQUIP_EVENT "items.equip"
/** A result that never came (sent, but the server is down) frees the guard after this. */
#define PURCHASE_GUARD_SECONDS 65.0
/** A result later than this opens no menu: the player may be in a fight by now (#1467). */
#define PURCHASE_LATE_SECONDS 6.0

StringMap g_PendingPurchases;   // eventId → userid (purchases this plugin is waiting for)

// One purchase in flight per player (double presses, a second panel). Kept by
// userid, not cleared on disconnect: a map change reconnects the same userid and
// its result still settles the wallet shown in the snapshot.
static char s_sBuyEvent[MAXPLAYERS + 1][80];
static int s_iBuyUser[MAXPLAYERS + 1];
static float s_fBuyStarted[MAXPLAYERS + 1];
static bool s_bBuyPatched[MAXPLAYERS + 1];   // wallet.credits lowered locally
static int s_iBuyWallet[MAXPLAYERS + 1];     // the value written
static int s_iBuyDebit[MAXPLAYERS + 1];      // what it was lowered by

static void Purchase_Init()
{
	if (g_PendingPurchases == null)
	{
		g_PendingPurchases = new StringMap();
	}
}

/** Optimistic local write of the wallet (the next snapshot refresh or hot patch wins). */
static void Purchase_PatchWallet(int client, int cents)
{
	JSONObject wallet = new JSONObject();
	wallet.SetInt("credits", cents);
	TitanAPI_PatchLocal(client, "wallet", wallet);
	delete wallet;
}

/** This player's purchase still waiting for its result (false once it timed out). */
static bool Purchase_InFlight(int client)
{
	if (s_sBuyEvent[client][0] == '\0' || s_iBuyUser[client] != GetClientUserId(client))
	{
		return false;
	}
	if (GetEngineTime() - s_fBuyStarted[client] < PURCHASE_GUARD_SECONDS)
	{
		return true;
	}
	// The result never came: we cannot know whether it was charged, so the server's balance decides.
	s_sBuyEvent[client][0] = '\0';
	if (s_bBuyPatched[client] && g_bApi)
	{
		TitanAPI_RefreshPlayer(client, "wallet");
	}
	s_bBuyPatched[client] = false;
	return false;
}

/** Refused or expired: nothing was charged, undo our debit unless a refresh already replaced it. */
static void Purchase_Rollback(int client)
{
	int credits;
	if (s_bBuyPatched[client] && Store_ReadCredits(client, credits) && credits == s_iBuyWallet[client])
	{
		Purchase_PatchWallet(client, credits + s_iBuyDebit[client]);
	}
	s_bBuyPatched[client] = false;
}

void Purchase_Start(int client, const char[] id, int quantity)
{
	float started = GetEngineTime();
	Purchase_Init();
	CatalogItem item;
	if (!Catalog_Find(id, item))
	{
		Titan_PrintToChat(client, "This item is no longer sold in the shop.");
		return;
	}
	if (Purchase_InFlight(client))
	{
		Titan_PrintToChat(client, "Please wait for your previous purchase to finish.");
		return;
	}
	// The live wallet refuses at once what the server would refuse (INSUFFICIENT_FUNDS).
	// A snapshot read from the local cache may be old: then only the server decides.
	int total = Store_BulkTotal(Store_UnitPrice(item), quantity);
	int credits = 0;
	bool live = g_bApi && TitanAPI_IsPlayerLoaded(client) && !TitanAPI_IsPlayerFromCache(client)
		&& Store_ReadCredits(client, credits);
	if (live && credits < total)
	{
		Store_Hud(client, 2.0, "You do not have enough credits.");
		Titan_PrintToChat(client, "You do not have enough credits.");
		Menus_ShowMain(client);
		TitanPerf_Log("buy", "cache", started);
		return;
	}
	if (!Store_RequireOnline(client))
	{
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("itemRef", item.id);
	payload.SetInt("quantity", quantity);
	payload.SetInt("expectedUnitPriceCents", Store_UnitPrice(item));
	char eventId[80];
	bool queued = TitanAPI_EmitEx(client, TITAN_EV_STORE_PURCHASE, payload, TITAN_EV_STORE_PURCHASE_FLAGS, eventId, sizeof(eventId));
	delete payload;
	if (!queued)
	{
		Titan_PrintToChat(client, "Service temporarily unavailable. You were not charged.");
		return;
	}
	g_PendingPurchases.SetValue(eventId, GetClientUserId(client));
	strcopy(s_sBuyEvent[client], sizeof(s_sBuyEvent[]), eventId);
	s_iBuyUser[client] = GetClientUserId(client);
	s_fBuyStarted[client] = started;
	s_bBuyPatched[client] = live;
	if (live)
	{
		// The wallet shows the debit now; the result settles it (or the refusal undoes it).
		s_iBuyWallet[client] = credits - total;
		s_iBuyDebit[client] = total;
		Purchase_PatchWallet(client, credits - total);
	}
	Titan_ShowLoading(client, "Buying...");
	Store_Hud(client, 2.0, "Processing purchase…");
}

void Purchase_OnResult(const char[] eventId, const char[] steamId64, TitanEventStatus status,
                       const char[] code, JSONObject result)
{
	Purchase_Init();
	if (status == TitanEvent_Retry)
	{
		return; // still queued: keep waiting (and the guard)
	}
	g_PendingPurchases.Remove(eventId);
	int client = Store_ClientOf(steamId64);
	if (client == 0)
	{
		return;
	}
	// A duplicate is shown too: it was bought, but the first answer never arrived.
	bool late = true;
	if (s_iBuyUser[client] == GetClientUserId(client) && StrEqual(s_sBuyEvent[client], eventId))
	{
		TitanPerf_Log("buy", "api", s_fBuyStarted[client]);
		late = GetEngineTime() - s_fBuyStarted[client] > PURCHASE_LATE_SECONDS;
		s_sBuyEvent[client][0] = '\0';
		if (status == TitanEvent_Applied)
		{
			// The server's balance after the debit (the same value its hot patch brings next).
			if (result != null && result.HasKey("balanceCents"))
			{
				Purchase_PatchWallet(client, result.GetInt("balanceCents"));
			}
			s_bBuyPatched[client] = false;
		}
		else if (status == TitanEvent_Duplicate)
		{
			s_bBuyPatched[client] = false; // charged once before: our debit stands
		}
		else
		{
			Purchase_Rollback(client);
		}
	}
	Titan_HideLoading(client);
	switch (status)
	{
		case TitanEvent_Applied, TitanEvent_Duplicate:
		{
			Purchase_Done(client, result, late);
		}
		case TitanEvent_Expired:
		{
			Titan_PrintToChat(client, "The server did not answer in time. Nothing was bought and you were not charged. You can try again.");
		}
		case TitanEvent_Offline, TitanEvent_Dropped:
		{
			Titan_PrintToChat(client, "Service temporarily unavailable. You were not charged.");
		}
		case TitanEvent_Rejected:
		{
			if (StrEqual(code, "INSUFFICIENT_FUNDS"))
			{
				Store_Hud(client, 2.0, "You do not have enough credits.");
				Titan_PrintToChat(client, "You do not have enough credits.");
				Purchase_BackToShop(client, late);
			}
			else if (StrEqual(code, "PRICE_CHANGED"))
			{
				Titan_PrintToChat(client, "The price of this item changed. Please check it again.");
				Catalog_Sync();
			}
			else if (StrEqual(code, "NOT_PURCHASABLE") || StrEqual(code, "ITEM_NOT_FOUND"))
			{
				Titan_PrintToChat(client, "This item is no longer sold in the shop.");
			}
			else
			{
				Titan_PrintToChat(client, "The purchase failed (%s). You were not charged.", code);
			}
		}
	}
}

/** The shop again, unless the result came late. */
static void Purchase_BackToShop(int client, bool late)
{
	if (!late)
	{
		Menus_ShowMain(client);
	}
}

static void Purchase_Done(int client, JSONObject result, bool late)
{
	Store_Hud(client, 2.0, "Items Purchased.");
	Titan_PrintToChat(client, "Item purchased.");
	if (result == null || !result.HasKey("item"))
	{
		Purchase_BackToShop(client, late);
		return;
	}
	JSONObject item = view_as<JSONObject>(result.Get("item"));
	char quality[24], name[96], display[160];
	item.GetString("quality", quality, sizeof(quality));
	item.GetString("name", name, sizeof(name));
	delete item;
	Purchase_Announce(client, quality, name, result.HasKey("quantity") ? result.GetInt("quantity") : 1);
	if (!result.GetBool("equippable"))
	{
		Purchase_BackToShop(client, late);
		return;
	}
	if (late)
	{
		Titan_PrintToChat(client, "Equip it from your loadout (/loadout).");
		return;
	}
	JSONArray ids = view_as<JSONArray>(result.Get("inventoryIds"));
	char inventoryId[32];
	if (ids.Length > 0)
	{
		ids.GetString(0, inventoryId, sizeof(inventoryId));
	}
	delete ids;
	if (inventoryId[0] == '\0')
	{
		Menus_ShowMain(client);
		return;
	}
	Store_DisplayName(quality, name, display, sizeof(display));
	Menu menu = new Menu(Purchase_EquipHandler);
	Titan_MenuTitle(menu, "Equip %s?", display);
	menu.AddItem(inventoryId, "Yes");
	menu.AddItem("", "No");
	menu.ExitButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
}

/**
 * Legacy Item_Create(..., "purchased", ...): "<name> has purchased: <item>" to
 * everyone with item notifications on, plus the "New Item" hint to the buyer.
 */
static void Purchase_Announce(int client, const char[] quality, const char[] name, int quantity)
{
	if (quantity < 1)
	{
		quantity = 1;
	}
	Store_PrintItemMessageAll(client, "purchased", quality, name, quantity);
	char display[160];
	Store_DisplayName(quality, name, display, sizeof(display));
	if (quantity > 1)
	{
		PrintHintText(client, "New Items: %s (x%d)", display, quantity);
	}
	else
	{
		PrintHintText(client, "New Item: %s", display);
	}
}

public int Purchase_EquipHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char inventoryId[32];
		menu.GetItem(param, inventoryId, sizeof(inventoryId));
		if (inventoryId[0] == '\0')
		{
			Menus_ShowMain(client);
		}
		else
		{
			Purchase_Equip(client, inventoryId);
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/** Legacy Loadout_EquipItem: the equip itself is the items domain's event. */
static void Purchase_Equip(int client, const char[] inventoryId)
{
	int preset = 0;
	TitanAPI_GetSetting(client, "loadoutPreset", preset);
	JSONObject payload = new JSONObject();
	payload.SetString("inventoryId", inventoryId);
	payload.SetInt("preset", preset);
	bool queued = TitanAPI_Emit(client, ITEMS_EQUIP_EVENT, payload, TitanEmit_Immediate);
	delete payload;
	if (queued)
	{
		Titan_PrintToChat(client, "Equipping your new item…");
	}
	else
	{
		Titan_PrintToChat(client, "Equip it from your loadout (/loadout).");
	}
}

/* ---------------------------------- cart ---------------------------------- */

void Purchase_AddToCart(int client, const char[] id)
{
	CatalogItem item;
	if (!Catalog_Find(id, item))
	{
		Titan_PrintToChat(client, "This item is no longer sold in the shop.");
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("itemRef", item.id);
	bool queued = TitanAPI_Emit(client, TITAN_EV_STORE_CART_ADD, payload, TITAN_EV_STORE_CART_ADD_FLAGS);
	delete payload;
	if (!queued)
	{
		Titan_PrintToChat(client, "Service temporarily unavailable.");
		return;
	}
	Store_Hud(client, 2.0, "Adding to Cart…");
	Inspect_Show(client, id);
}

void Purchase_OnCartResult(const char[] steamId64, TitanEventStatus status, const char[] code,
                           JSONObject result)
{
	int client = Store_ClientOf(steamId64);
	if (client == 0)
	{
		return;
	}
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate)
	{
		Store_Hud(client, 2.0, "Added to Cart.");
		Titan_PrintToChat(client, "Added item to cart (%d in cart). Type /cart to check out.", result != null ? result.GetInt("cartCount") : 0);
	}
	else if (StrEqual(code, "CART_FULL"))
	{
		Titan_PrintToChat(client, "Your cart is full. Check it out on the website (/cart).");
	}
	else if (status == TitanEvent_Rejected || status == TitanEvent_Expired)
	{
		Titan_PrintToChat(client, "The item could not be added to your cart (%s).", code[0] != '\0' ? code : "expired");
	}
}
