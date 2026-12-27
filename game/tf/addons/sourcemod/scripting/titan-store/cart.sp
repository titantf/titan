// titan-store: !cart, the website's shopping cart as a menu (titantf/titan#1953).
// The server owns the cart, its prices, the voucher and the payment
// (`GET /players/:steamId64/cart`, `store.cart.set`, `store.cart.clear`,
// `store.cart.checkout`); the plugin only draws them. A payment sends the total
// the player saw: when the cart costs more by now the server refuses it, and
// the menu asks again with the new total. Its event id is the idempotency key,
// so a resend after a lost answer or a map change never charges twice.
// Money is text in cents: a full cart can cost more than a cell holds. Gems
// (#233) are whole numbers that the server keeps within a cell.
// The screens are in ./cart_menus.sp, the payment in ./cart_pay.sp.

/** Units one cart holds (contract CART_MAX_UNITS). */
#define CART_MAX_UNITS 100
#define CART_MONEY_LEN 24
/** "$12.50 + 200 gems" */
#define CART_AMOUNTS_LEN 80
/** `sm_cart from:sm_pages`: opened by the "Website pages" menu of titan-players. */
#define CART_FROM_PAGES "from:sm_pages"

/** The menu that Back returns to (#1915). */
enum CartFrom
{
	CartFrom_Chat = 0, // typed: no Back
	CartFrom_Store,
	CartFrom_Pages,
	CartFrom_Shop,
	CartFrom_Item
}

enum CartView
{
	CartView_List = 0,
	CartView_Item,
	CartView_Confirm,
	CartView_Changed // the confirm screen again: the total is not the one shown before
}

enum struct CartRow
{
	char ref[STORE_ID_LEN];
	char name[128];
	int n;
	int cur; // what unit and total are in (CURRENCY_*)
	char unit[CART_MONEY_LEN];
	char total[CART_MONEY_LEN];
	bool ended; // its sale ended: shown, never paid for
}

enum struct CartState
{
	ArrayList rows;
	int count;
	char balance[CART_MONEY_LEN];
	char total[CART_MONEY_LEN];
	char left[CART_MONEY_LEN];
	char missing[CART_MONEY_LEN];
	char voucher[64];
	char voucherProblem[64];
	char discount[CART_MONEY_LEN];
	// Per currency; the credits are the texts above.
	int otherTotal[CURRENCY_COUNT];
	int otherBalance[CURRENCY_COUNT];
	int otherLeft[CURRENCY_COUNT];
	int otherMissing[CURRENCY_COUNT];

	CartFrom from;
	char fromItem[STORE_ID_LEN];
	char ref[STORE_ID_LEN]; // the item on the item screen
	int page;
	int serial;             // the newest read; an older answer is dropped
	char change[80];        // event id of the change the menu waits for
}

CartState g_Cart[MAXPLAYERS + 1];

void Cart_Init()
{
	RegConsoleCmd("sm_cart", Command_Cart, "Open your shopping cart and pay.");
	RegConsoleCmd("sm_shoppingcart", Command_Cart, "Open your shopping cart and pay.");
}

void Cart_ResetClient(int client)
{
	delete g_Cart[client].rows;
	g_Cart[client].count = 0;
	g_Cart[client].page = 0;
	g_Cart[client].from = CartFrom_Chat;
	g_Cart[client].change[0] = '\0';
	g_Cart[client].serial++;
	g_bItemFromCart[client] = false;
}

public Action Command_Cart(int client, int args)
{
	if (!Store_IsHuman(client))
	{
		return Plugin_Handled;
	}
	CartFrom from = CartFrom_Chat;
	if (GetCmdReplySource() != SM_REPLY_TO_CHAT)
	{
		// A menu ran it: "Website pages" says so, else it was the store hub.
		char arg[32];
		GetCmdArgString(arg, sizeof(arg));
		from = StrEqual(arg, CART_FROM_PAGES) ? CartFrom_Pages : CartFrom_Store;
	}
	Cart_Open(client, from);
	return Plugin_Handled;
}

/* ---------------------------------- open ---------------------------------- */

void Cart_Open(int client, CartFrom from)
{
	g_Cart[client].from = from;
	g_Cart[client].page = 0;
	Cart_Load(client, CartView_List);
}

void Cart_OpenFromShop(int client)
{
	Cart_Open(client, CartFrom_Shop);
}

/** "Open cart" on the item panel. An item opened from the cart goes back to that cart. */
void Cart_OpenFromItem(int client)
{
	if (g_bItemFromCart[client])
	{
		g_bItemFromCart[client] = false;
		Cart_Load(client, CartView_List);
		return;
	}
	strcopy(g_Cart[client].fromItem, sizeof(CartState::fromItem), g_sSelected[client]);
	Cart_Open(client, CartFrom_Item);
}

/** Back from an item's details to the cart they were opened from. */
void Cart_BackToItem(int client)
{
	Cart_Load(client, CartView_Item);
}

/** Back from the cart: the menu it was opened from. */
void Cart_Leave(int client)
{
	switch (g_Cart[client].from)
	{
		case CartFrom_Store:
		{
			FakeClientCommandEx(client, "sm_store");
		}
		case CartFrom_Pages:
		{
			FakeClientCommandEx(client, "sm_pages back");
		}
		case CartFrom_Shop:
		{
			Menus_ShowMain(client);
		}
		case CartFrom_Item:
		{
			Inspect_Show(client, g_Cart[client].fromItem);
		}
	}
}

/* ---------------------------------- read ---------------------------------- */

/** Titan_LoadingRetry: a read may be asked again, a payment never. */
static void Cart_Retry(int client, any view)
{
	Cart_Load(client, view);
}

/** Read the cart, then show `view`. */
void Cart_Load(int client, CartView view)
{
	char steamId[24];
	if (!Store_RequireOnline(client))
	{
		return;
	}
	if (!TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Titan_PrintToChat(client, "%t", "Cart no account");
		return;
	}
	char path[64];
	Format(path, sizeof(path), "/players/%s/cart", steamId);
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(++g_Cart[client].serial);
	pack.WriteCell(view);
	pack.WriteFloat(GetEngineTime());
	Store_ShowLoading(client, "Cart loading");
	Titan_LoadingRetry(client, Cart_Retry, view);
	StringMap query = new StringMap();
	query.SetString("gems", "1"); // this plugin shows prices in gems (#233)
	TitanAPI_Get(path, query, Cart_OnLoaded, pack);
	delete query;
}

public void Cart_OnLoaded(int httpStatus, JSON body, const char[] error, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int serial = pack.ReadCell();
	CartView view = pack.ReadCell();
	float started = pack.ReadFloat();
	delete pack;
	if (client == 0 || serial != g_Cart[client].serial || !Titan_HideLoading(client))
	{
		return;
	}
	if (httpStatus == 404)
	{
		Web_Open(client, "Cart page title", "/cart"); // a titan.tf without the cart menu yet
		return;
	}
	if (httpStatus != 200 || body == null)
	{
		char reason[128];
		FormatEx(reason, sizeof(reason), "%T", "Cart not read", client);
		Titan_LoadingFailed(client, reason);
		return;
	}
	Cart_Read(client, view_as<JSONObject>(body));
	TitanPerf_Log("cart", "api", started);
	Cart_Show(client, view);
}

static void Cart_Read(int client, JSONObject root)
{
	delete g_Cart[client].rows;
	g_Cart[client].rows = new ArrayList(sizeof(CartRow));
	g_Cart[client].count = root.GetInt("count");
	root.GetString("balanceCents", g_Cart[client].balance, sizeof(CartState::balance));
	root.GetString("totalCents", g_Cart[client].total, sizeof(CartState::total));
	root.GetString("leftCents", g_Cart[client].left, sizeof(CartState::left));
	root.GetString("missingCents", g_Cart[client].missing, sizeof(CartState::missing));
	Cart_ReadOthers(client, root);
	Cart_ReadRows(client, root, "lines", false);
	Cart_ReadRows(client, root, "ended", true);

	g_Cart[client].voucher[0] = '\0';
	g_Cart[client].voucherProblem[0] = '\0';
	g_Cart[client].discount[0] = '\0';
	if (root.HasKey("voucher") && !root.IsNull("voucher"))
	{
		JSONObject voucher = view_as<JSONObject>(root.Get("voucher"));
		voucher.GetString("name", g_Cart[client].voucher, sizeof(CartState::voucher));
		voucher.GetString("problem", g_Cart[client].voucherProblem, sizeof(CartState::voucherProblem));
		voucher.GetString("discountCents", g_Cart[client].discount, sizeof(CartState::discount));
		delete voucher;
		TitanAPI_SanitizeRemoteText(g_Cart[client].voucher, sizeof(CartState::voucher));
	}
}

/** What the cart costs in gems, and what the player has of them. */
static void Cart_ReadOthers(int client, JSONObject root)
{
	for (int cur = 0; cur < CURRENCY_COUNT; cur++)
	{
		g_Cart[client].otherTotal[cur] = 0;
		g_Cart[client].otherBalance[cur] = 0;
		g_Cart[client].otherLeft[cur] = 0;
		g_Cart[client].otherMissing[cur] = 0;
	}
	if (!root.HasKey("other") || root.IsNull("other"))
	{
		return;
	}
	JSONArray list = view_as<JSONArray>(root.Get("other"));
	for (int i = 0; i < list.Length; i++)
	{
		JSONObject one = view_as<JSONObject>(list.Get(i));
		int cur = Store_ReadCurrency(one, "currency");
		g_Cart[client].otherTotal[cur] = one.GetInt("amount");
		g_Cart[client].otherBalance[cur] = one.GetInt("balance");
		g_Cart[client].otherLeft[cur] = one.GetInt("left");
		g_Cart[client].otherMissing[cur] = one.GetInt("missing");
		delete one;
	}
	delete list;
}

static void Cart_ReadRows(int client, JSONObject root, const char[] key, bool ended)
{
	JSONArray list = view_as<JSONArray>(root.Get(key));
	char quality[24], name[96];
	for (int i = 0; i < list.Length; i++)
	{
		JSONObject line = view_as<JSONObject>(list.Get(i));
		CartRow row;
		line.GetString("ref", row.ref, sizeof(row.ref));
		line.GetString("quality", quality, sizeof(quality));
		line.GetString("name", name, sizeof(name));
		Store_DisplayName(quality, name, row.name, sizeof(row.name));
		row.n = line.GetInt("n");
		row.cur = Store_ReadCurrency(line, "cur");
		row.ended = ended;
		if (!ended)
		{
			line.GetString("unitCents", row.unit, sizeof(row.unit));
			line.GetString("totalCents", row.total, sizeof(row.total));
		}
		g_Cart[client].rows.PushArray(row, sizeof(row));
		delete line;
	}
	delete list;
}

/** The item on the item screen; false when it is no longer in the cart. */
bool Cart_FindRow(int client, CartRow row)
{
	if (g_Cart[client].rows == null)
	{
		return false;
	}
	for (int i = 0; i < g_Cart[client].rows.Length; i++)
	{
		g_Cart[client].rows.GetArray(i, row, sizeof(row));
		if (StrEqual(row.ref, g_Cart[client].ref))
		{
			return true;
		}
	}
	return false;
}

/* --------------------------------- change --------------------------------- */

void Cart_SetQuantity(int client, const char[] ref, int quantity)
{
	JSONObject payload = new JSONObject();
	payload.SetString("itemRef", ref);
	payload.SetInt("quantity", quantity);
	Cart_Change(client, TITAN_EV_STORE_CART_SET, payload, TITAN_EV_STORE_CART_SET_FLAGS);
	delete payload;
}

/** The menu comes back with the server's cart once the result is there. */
void Cart_Change(int client, const char[] type, JSONObject payload, TitanEmitFlags flags)
{
	if (!Store_RequireOnline(client))
	{
		return;
	}
	if (!TitanAPI_EmitEx(client, type, payload, flags, g_Cart[client].change, sizeof(CartState::change)))
	{
		g_Cart[client].change[0] = '\0';
		Titan_PrintToChat(client, "%t", "Cart offline");
		return;
	}
	Store_ShowLoading(client, "Cart changing");
}

void Cart_OnChanged(const char[] eventId, const char[] steamId64, TitanEventStatus status, const char[] code)
{
	int client = Store_ClientOf(steamId64);
	if (status == TitanEvent_Retry || client == 0 || !StrEqual(eventId, g_Cart[client].change))
	{
		return;
	}
	g_Cart[client].change[0] = '\0';
	bool wanted = Titan_HideLoading(client);
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (StrEqual(code, "NOT_IN_CART"))
		{
			Titan_PrintToChat(client, "%t", "Cart item gone");
		}
		else if (StrEqual(code, "CART_FULL"))
		{
			Titan_PrintToChat(client, "%t", "Cart full", CART_MAX_UNITS);
		}
		else if (StrEqual(code, "NOT_PURCHASABLE") || StrEqual(code, "ITEM_NOT_FOUND")
			|| StrEqual(code, "SALE_NOT_STARTED"))
		{
			Titan_PrintToChat(client, "%t", "Item left the shop");
		}
		else if (StrEqual(code, "SALE_ENDED"))
		{
			Titan_PrintToChat(client, "%t", "Cart sale ended");
		}
		else
		{
			Titan_PrintToChat(client, "%t", "Cart not changed");
		}
	}
	if (wanted)
	{
		Cart_Load(client, CartView_Item); // the list when the item is gone
	}
}
