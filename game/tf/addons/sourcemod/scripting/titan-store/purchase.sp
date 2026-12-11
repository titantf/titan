// titan-store: purchases and the website cart (legacy titan/item/shop/
// purchase.sp + cart.sp). The server prices, debits and grants
// (`store.purchase`, immediate, refused while offline); the plugin only shows
// "processing", then the outcome from TitanAPI_OnEventResult, and offers to
// equip the new item (`items.equip`, cross-domain emitter allowed by §13).

#define ITEMS_EQUIP_EVENT "items.equip"

StringMap g_PendingPurchases;   // eventId → userid (purchases this plugin is waiting for)

static void Purchase_Init()
{
	if (g_PendingPurchases == null)
	{
		g_PendingPurchases = new StringMap();
	}
}

void Purchase_Start(int client, const char[] id, int quantity)
{
	Purchase_Init();
	CatalogItem item;
	if (!Catalog_Find(id, item))
	{
		Titan_PrintToChat(client, "This item is no longer sold in the shop.");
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
	Store_Hud(client, 2.0, "Processing purchase…");
}

void Purchase_OnResult(const char[] eventId, const char[] steamId64, TitanEventStatus status,
                       const char[] code, JSONObject result)
{
	Purchase_Init();
	bool pending = g_PendingPurchases.Remove(eventId);
	int client = Store_ClientOf(steamId64);
	if (client == 0)
	{
		return;
	}
	// A duplicate we were not waiting for was already shown before a reload.
	if (status == TitanEvent_Duplicate && !pending)
	{
		return;
	}
	switch (status)
	{
		case TitanEvent_Applied, TitanEvent_Duplicate:
		{
			Purchase_Done(client, result);
		}
		case TitanEvent_Expired:
		{
			Titan_PrintToChat(client, "The purchase timed out. You were not charged.");
		}
		case TitanEvent_Rejected:
		{
			if (StrEqual(code, "INSUFFICIENT_FUNDS"))
			{
				Store_Hud(client, 2.0, "You do not have enough credits.");
				Titan_PrintToChat(client, "You do not have enough credits.");
				Menus_ShowMain(client);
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

static void Purchase_Done(int client, JSONObject result)
{
	Store_Hud(client, 2.0, "Items Purchased.");
	Titan_PrintToChat(client, "Item purchased.");
	if (result == null || !result.HasKey("item"))
	{
		Menus_ShowMain(client);
		return;
	}
	JSONObject item = view_as<JSONObject>(result.Get("item"));
	char quality[24], name[96], display[160];
	item.GetString("quality", quality, sizeof(quality));
	item.GetString("name", name, sizeof(name));
	delete item;
	if (!result.GetBool("equippable"))
	{
		Menus_ShowMain(client);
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
	menu.SetTitle("Equip %s?", display);
	menu.AddItem(inventoryId, "Yes");
	menu.AddItem("", "No");
	menu.ExitButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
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
	if (client == 0 || status == TitanEvent_Duplicate)
	{
		return;
	}
	if (status == TitanEvent_Applied)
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
