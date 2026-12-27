// titan-store: purchases and "Add to Cart" (legacy titan/item/shop/
// purchase.sp + cart.sp; the cart itself is ./cart.sp). The server prices, debits and grants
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
static bool s_bBuyPatched[MAXPLAYERS + 1];   // the wallet lowered locally
static int s_iBuyWallet[MAXPLAYERS + 1];     // the value written
static int s_iBuyDebit[MAXPLAYERS + 1];      // what it was lowered by
static int s_iBuyCurrency[MAXPLAYERS + 1];   // the balance that pays (CURRENCY_*)

static void Purchase_Init()
{
	if (g_PendingPurchases == null)
	{
		g_PendingPurchases = new StringMap();
	}
}

/** Optimistic local write of the wallet (the next snapshot refresh or hot patch wins). */
void Purchase_PatchWallet(int client, int balance, int cur = CURRENCY_CREDITS)
{
	char key[16];
	Store_CurrencyKey(cur, key, sizeof(key));
	JSONObject wallet = new JSONObject();
	wallet.SetInt(key, balance);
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
	int cur = s_iBuyCurrency[client];
	int balance;
	if (s_bBuyPatched[client] && Store_ReadBalance(client, cur, balance) && balance == s_iBuyWallet[client])
	{
		Purchase_PatchWallet(client, balance + s_iBuyDebit[client], cur);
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
		Titan_PrintToChat(client, "%t", "Item left the shop");
		return;
	}
	if (Purchase_InFlight(client))
	{
		Titan_PrintToChat(client, "%t", "Buy still running");
		Purchase_KeepItem(client, false);
		return;
	}
	// The live wallet refuses at once what the server would refuse (INSUFFICIENT_FUNDS).
	// A snapshot read from the local cache may be old: then only the server decides.
	int total = Store_ItemTotal(item, quantity);
	int balance = 0;
	bool live = g_bApi && TitanAPI_IsPlayerLoaded(client) && !TitanAPI_IsPlayerFromCache(client)
		&& Store_ReadBalance(client, item.cur, balance);
	if (live && balance < total)
	{
		Store_SayNotEnough(client, item.cur);
		Purchase_KeepItem(client, false);
		TitanPerf_Log("buy", "cache", started);
		return;
	}
	if (!Store_RequireOnline(client))
	{
		Purchase_KeepItem(client, false);
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("itemRef", item.id);
	payload.SetInt("quantity", quantity);
	payload.SetInt("expectedUnitPriceCents", Store_UnitPrice(item));
	if (item.cur != CURRENCY_CREDITS)
	{
		char key[16];
		Store_CurrencyKey(item.cur, key, sizeof(key));
		payload.SetString("currency", key);
	}
	char eventId[80];
	bool queued = TitanAPI_EmitEx(client, TITAN_EV_STORE_PURCHASE, payload, TITAN_EV_STORE_PURCHASE_FLAGS, eventId, sizeof(eventId));
	delete payload;
	if (!queued)
	{
		Titan_PrintToChat(client, "%t", "Not charged offline");
		Purchase_KeepItem(client, false);
		return;
	}
	g_PendingPurchases.SetValue(eventId, GetClientUserId(client));
	strcopy(s_sBuyEvent[client], sizeof(s_sBuyEvent[]), eventId);
	s_iBuyUser[client] = GetClientUserId(client);
	s_fBuyStarted[client] = started;
	s_iBuyCurrency[client] = item.cur;
	s_bBuyPatched[client] = live;
	if (live)
	{
		// The wallet shows the debit now; the result settles it (or the refusal undoes it).
		s_iBuyWallet[client] = balance - total;
		s_iBuyDebit[client] = total;
		Purchase_PatchWallet(client, balance - total, item.cur);
	}
	Store_ShowLoading(client, "Buy loading");
	Store_Hud(client, 2.0, "Buy processing");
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
				Purchase_PatchWallet(client, result.GetInt("balanceCents"), Store_ReadCurrency(result, "currency"));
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
			Titan_PrintToChat(client, "%t", "Not charged timeout");
			Purchase_KeepItem(client, late);
		}
		case TitanEvent_Offline, TitanEvent_Dropped:
		{
			Titan_PrintToChat(client, "%t", "Not charged offline");
			Purchase_KeepItem(client, late);
		}
		case TitanEvent_Rejected:
		{
			if (StrEqual(code, "INSUFFICIENT_FUNDS"))
			{
				Store_SayNotEnough(client, s_iBuyCurrency[client]);
				Purchase_KeepItem(client, late);
			}
			else if (StrEqual(code, "PRICE_CHANGED"))
			{
				Titan_PrintToChat(client, "%t", "Buy price changed");
				Purchase_KeepFresh(client, late);
			}
			else if (Purchase_NotSold(code))
			{
				Titan_PrintToChat(client, "%t", "Item left the shop");
				Catalog_Sync(true);
				Purchase_BackToShop(client, late);
			}
			else if (StrEqual(code, "SOLD_OUT"))
			{
				Titan_PrintToChat(client, "%t", "Buy sold out");
				Purchase_KeepFresh(client, late);
			}
			else if (StrEqual(code, "PLUS_REQUIRED"))
			{
				Titan_PrintToChat(client, "%t", "Buy needs plus");
				Purchase_KeepItem(client, late);
			}
			else if (StrEqual(code, "BUDGET_EXCEEDED"))
			{
				Titan_PrintToChat(client, "%t", "Buy server limit");
				Purchase_KeepItem(client, late);
			}
			else if (StrEqual(code, "RATE_LIMITED"))
			{
				Titan_PrintToChat(client, "%t", "Not charged busy");
				Purchase_KeepItem(client, late);
			}
			else
			{
				LogMessage("Purchase %s of %s refused: %s", eventId, steamId64, code);
				Titan_PrintToChat(client, "%t", "Buy failed");
				Purchase_KeepItem(client, late);
			}
		}
	}
}

/** The list the item was picked from, unless the result came late. */
static void Purchase_BackToShop(int client, bool late)
{
	if (!late)
	{
		Menus_Back(client);
	}
}

/** Nothing was bought: the item stays open, so the player can try again (#2029). */
static void Purchase_KeepItem(int client, bool late)
{
	if (!late)
	{
		Inspect_Show(client, g_sSelected[client], g_bItemFromCart[client]);
	}
}

static bool Purchase_IsCatalogFresh(int client)
{
	return !g_bCatalogSyncing;
}

static void Purchase_OpenFresh(int client, any data)
{
	Purchase_KeepItem(client, false);
}

/** The same after the price or the stock changed: read the catalog first, so the panel shows the new one. */
static void Purchase_KeepFresh(int client, bool late)
{
	Catalog_Sync(true);
	if (!late)
	{
		char text[64];
		FormatEx(text, sizeof(text), "%T", "Buy reading price", client);
		Titan_LoadingUntil(client, Purchase_IsCatalogFresh, Purchase_OpenFresh, 0, text);
	}
}

static void Purchase_Done(int client, JSONObject result, bool late)
{
	Store_Hud(client, 2.0, "Items purchased");
	Titan_PrintToChat(client, "%t", "Buy done");
	if (result == null || !result.HasKey("item"))
	{
		Purchase_BackToShop(client, late);
		return;
	}
	JSONObject item = view_as<JSONObject>(result.Get("item"));
	char quality[24], name[96], func[48], display[160];
	item.GetString("quality", quality, sizeof(quality));
	item.GetString("name", name, sizeof(name));
	item.GetString("function", func, sizeof(func));
	delete item;
	int quantity = result.HasKey("quantity") ? result.GetInt("quantity") : 1;
	Purchase_Announce(client, quality, name, quantity);
	bool equippable = result.GetBool("equippable");
	if (late && equippable)
	{
		Titan_PrintToChat(client, "%t", "Equip by hand");
		return;
	}
	if (late)
	{
		return;
	}
	JSONArray ids = view_as<JSONArray>(result.Get("inventoryIds"));
	char inventoryId[32];
	if (ids.Length > 0)
	{
		ids.GetString(0, inventoryId, sizeof(inventoryId));
	}
	delete ids;
	if (inventoryId[0] != '\0' && Bought_Offer(client, inventoryId, func, name, quality, quantity))
	{
		return; // a chest, a fragment or a gift card: "Open it now"
	}
	if (inventoryId[0] == '\0' || !equippable)
	{
		Menus_Back(client);
		return;
	}
	Store_DisplayName(quality, name, display, sizeof(display));
	Menu menu = new Menu(Purchase_EquipHandler);
	Titan_MenuTitle(menu, "%T", "Equip ask", client, display);
	Store_AddItem(menu, client, inventoryId, "Equip yes");
	Store_AddItem(menu, client, "", "Equip no");
	menu.ExitButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
}

/**
 * Legacy Item_Create(..., "purchased", ...): the phrase "Player purchased" to
 * everyone with item notifications on, plus the "New Item" hint to the buyer.
 */
static void Purchase_Announce(int client, const char[] quality, const char[] name, int quantity)
{
	if (quantity < 1)
	{
		quantity = 1;
	}
	Store_PrintItemMessageAll(client, "Player purchased", quality, name, quantity);
	char display[160], marked[168];
	Store_DisplayName(quality, name, display, sizeof(display));
	FormatEx(marked, sizeof(marked), FIT_NAME, display);
	if (quantity > 1)
	{
		Titan_FitHint(client, "bought item", "%t", "Buy hint many", marked, quantity);
	}
	else
	{
		Titan_FitHint(client, "bought item", "%t", "Buy hint one", marked);
	}
}

public int Purchase_EquipHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char inventoryId[32];
		menu.GetItem(param, inventoryId, sizeof(inventoryId));
		if (inventoryId[0] != '\0')
		{
			Purchase_Equip(client, inventoryId);
		}
		Menus_Back(client); // Yes or No: the page of the shop the item was on (#2029)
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
	// No preset: the server takes the one in use here (one tied to this server, or the current one).
	JSONObject payload = new JSONObject();
	payload.SetString("inventoryId", inventoryId);
	bool queued = TitanAPI_Emit(client, ITEMS_EQUIP_EVENT, payload, TitanEmit_Immediate);
	delete payload;
	if (queued)
	{
		Titan_PrintToChat(client, "%t", "Equip running");
	}
	else
	{
		Titan_PrintToChat(client, "%t", "Equip by hand");
	}
}

/* ---------------------------------- cart ---------------------------------- */

void Purchase_AddToCart(int client, const char[] id)
{
	CatalogItem item;
	if (!Catalog_Find(id, item))
	{
		Titan_PrintToChat(client, "%t", "Item left the shop");
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("itemRef", item.id);
	bool queued = TitanAPI_Emit(client, TITAN_EV_STORE_CART_ADD, payload, TITAN_EV_STORE_CART_ADD_FLAGS);
	delete payload;
	if (!queued)
	{
		Titan_PrintToChat(client, "%t", "Cart add offline");
		return;
	}
	Store_Hud(client, 2.0, "Cart add running");
	Inspect_Show(client, id, g_bItemFromCart[client]);
}

/** Refusals of an item the shop does not sell now: taken out, or outside the days of its sale. */
static bool Purchase_NotSold(const char[] code)
{
	return StrEqual(code, "NOT_PURCHASABLE") || StrEqual(code, "ITEM_NOT_FOUND")
		|| StrEqual(code, "SALE_ENDED") || StrEqual(code, "SALE_NOT_STARTED");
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
		Store_Hud(client, 2.0, "Cart add done");
		Titan_PrintToChat(client, "%t", "Cart add count", result != null ? result.GetInt("cartCount") : 0);
	}
	else if (StrEqual(code, "CART_FULL"))
	{
		Titan_PrintToChat(client, "%t", "Cart add full");
	}
	else if (Purchase_NotSold(code))
	{
		Titan_PrintToChat(client, "%t", "Item left the shop");
	}
	else if (status == TitanEvent_Rejected || status == TitanEvent_Expired)
	{
		LogMessage("Cart add of %s refused: %s", steamId64, code[0] != '\0' ? code : "expired");
		Titan_PrintToChat(client, "%t", "Cart add failed");
	}
}
