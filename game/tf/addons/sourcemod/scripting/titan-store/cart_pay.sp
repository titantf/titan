// titan-store: paying for the cart (./cart.sp, titantf/titan#1953). The server
// charges once per event id and refuses a total above the one the player saw.

/** Items said in chat to everyone after a payment. */
#define CART_ANNOUNCED 3

// One payment in flight per player, by userid: a map change reconnects the same one.
static char s_sPayEvent[MAXPLAYERS + 1][80];
static int s_iPayUser[MAXPLAYERS + 1];
static float s_fPayStarted[MAXPLAYERS + 1];

/** This player's payment still waiting for its result. */
static bool Cart_PayInFlight(int client)
{
	return s_sPayEvent[client][0] != '\0' && s_iPayUser[client] == GetClientUserId(client)
		&& GetEngineTime() - s_fPayStarted[client] < PURCHASE_GUARD_SECONDS;
}

/** `shown`: the "cents|gems" of the confirm screen. */
void Cart_Pay(int client, const char[] shown)
{
	if (Cart_PayInFlight(client))
	{
		Titan_PrintToChat(client, "%t", "Pay still running");
		return;
	}
	if (!Store_RequireOnline(client))
	{
		return;
	}
	char parts[CURRENCY_COUNT][CART_MONEY_LEN];
	ExplodeString(shown, "|", parts, sizeof(parts), sizeof(parts[]));
	JSONObject payload = new JSONObject();
	payload.SetString("expectedTotalCents", parts[CURRENCY_CREDITS]);
	JSONArray others = new JSONArray();
	for (int cur = CURRENCY_GEMS; cur < CURRENCY_COUNT; cur++)
	{
		int amount = StringToInt(parts[cur]);
		if (amount > 0)
		{
			char key[16];
			Store_CurrencyKey(cur, key, sizeof(key));
			JSONObject one = new JSONObject();
			one.SetInt("amount", amount);
			one.SetString("currency", key);
			others.Push(one);
			delete one;
		}
	}
	if (others.Length > 0)
	{
		payload.Set("expectedOther", others);
	}
	delete others;
	bool queued = TitanAPI_EmitEx(client, TITAN_EV_STORE_CART_CHECKOUT, payload, TITAN_EV_STORE_CART_CHECKOUT_FLAGS,
		s_sPayEvent[client], sizeof(s_sPayEvent[]));
	delete payload;
	if (!queued)
	{
		s_sPayEvent[client][0] = '\0';
		Titan_PrintToChat(client, "%t", "Not charged offline");
		return;
	}
	s_iPayUser[client] = GetClientUserId(client);
	s_fPayStarted[client] = GetEngineTime();
	Store_ShowLoading(client, "Pay loading");
}

void Cart_OnPaid(const char[] eventId, const char[] steamId64, TitanEventStatus status, const char[] code, JSONObject result)
{
	int client = Store_ClientOf(steamId64);
	if (status == TitanEvent_Retry || client == 0)
	{
		return; // still queued; a player who left hears it on the next join (titan-api/wait.sp)
	}
	bool wanted = false;
	if (s_iPayUser[client] == GetClientUserId(client) && StrEqual(s_sPayEvent[client], eventId))
	{
		TitanPerf_Log("cart-pay", "api", s_fPayStarted[client]);
		s_sPayEvent[client][0] = '\0';
		wanted = Titan_HideLoading(client) && GetEngineTime() - s_fPayStarted[client] <= PURCHASE_LATE_SECONDS;
	}
	switch (status)
	{
		case TitanEvent_Applied, TitanEvent_Duplicate:
		{
			Cart_Paid(client, result);
			if (wanted)
			{
				Cart_Leave(client);
			}
		}
		case TitanEvent_Expired:
		{
			Titan_PrintToChat(client, "%t", "Not charged timeout");
		}
		case TitanEvent_Offline, TitanEvent_Dropped:
		{
			Titan_PrintToChat(client, "%t", "Not charged offline");
		}
		case TitanEvent_Rejected:
		{
			CartView view = Cart_SayRefused(client, eventId, steamId64, code);
			if (wanted)
			{
				Cart_Load(client, view);
			}
		}
	}
}

/** Says why nothing was charged; returns the screen to show next. */
static CartView Cart_SayRefused(int client, const char[] eventId, const char[] steamId64, const char[] code)
{
	if (StrEqual(code, "PRICE_CHANGED"))
	{
		Titan_PrintToChat(client, "%t", "Pay price changed");
		return CartView_Changed;
	}
	if (StrContains(code, "VOUCHER_") == 0)
	{
		Titan_PrintToChat(client, "%t", "Pay voucher failed");
		return CartView_Changed;
	}
	if (StrEqual(code, "INSUFFICIENT_FUNDS"))
	{
		Titan_PrintToChat(client, "%t", "Pay no credits");
	}
	else if (StrEqual(code, "CART_EMPTY") || StrEqual(code, "CART_CHANGED"))
	{
		Titan_PrintToChat(client, "%t", "Pay cart changed");
	}
	else if (StrEqual(code, "SALE_ENDED") || StrEqual(code, "SALE_NOT_STARTED")
		|| StrEqual(code, "NOT_PURCHASABLE"))
	{
		Titan_PrintToChat(client, "%t", "Pay item gone");
	}
	else if (StrEqual(code, "SOLD_OUT"))
	{
		Titan_PrintToChat(client, "%t", "Pay sold out");
	}
	else if (StrEqual(code, "PLUS_REQUIRED"))
	{
		Titan_PrintToChat(client, "%t", "Pay needs plus");
	}
	else if (StrEqual(code, "BUDGET_EXCEEDED"))
	{
		Titan_PrintToChat(client, "%t", "Pay server limit");
	}
	else if (StrEqual(code, "RATE_LIMITED"))
	{
		Titan_PrintToChat(client, "%t", "Not charged busy");
	}
	else
	{
		LogMessage("Cart payment %s of %s refused: %s", eventId, steamId64, code);
		Titan_PrintToChat(client, "%t", "Pay failed");
	}
	return CartView_List;
}

static void Cart_Paid(int client, JSONObject result)
{
	Store_Hud(client, 2.0, "Items purchased");
	if (result == null || !result.HasKey("items"))
	{
		Titan_PrintToChat(client, "%t", "Pay done");
		TitanAPI_RefreshPlayer(client, "wallet");
		return;
	}
	char cents[CART_MONEY_LEN], total[CART_AMOUNTS_LEN], balance[CART_AMOUNTS_LEN];
	bool other = result.HasKey("other") && !result.IsNull("other");
	result.GetString("totalCents", cents, sizeof(cents));
	if (!other || !StrEqual(cents, "0"))
	{
		Cart_AddAmount(client, total, sizeof(total), CURRENCY_CREDITS, 0, cents);
	}
	result.GetString("balanceCents", cents, sizeof(cents));
	Cart_AddAmount(client, balance, sizeof(balance), CURRENCY_CREDITS, 0, cents);
	if (strlen(cents) <= 9)
	{
		Purchase_PatchWallet(client, StringToInt(cents));
	}
	else
	{
		TitanAPI_RefreshPlayer(client, "wallet"); // more than a cell holds
	}
	if (other)
	{
		JSONArray list = view_as<JSONArray>(result.Get("other"));
		for (int i = 0; i < list.Length; i++)
		{
			JSONObject one = view_as<JSONObject>(list.Get(i));
			int cur = Store_ReadCurrency(one, "currency");
			int left = one.GetInt("balance");
			Cart_AddAmount(client, total, sizeof(total), cur, one.GetInt("amount"));
			Cart_AddAmount(client, balance, sizeof(balance), cur, left);
			Purchase_PatchWallet(client, left, cur);
			delete one;
		}
		delete list;
	}
	int count = result.GetInt("count");
	Titan_PrintToChat(client, "%t", count == 1 ? "Pay done one" : "Pay done many", total, count, balance);

	JSONArray items = view_as<JSONArray>(result.Get("items"));
	char quality[24], name[96];
	for (int i = 0; i < items.Length && i < CART_ANNOUNCED; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		item.GetString("quality", quality, sizeof(quality));
		item.GetString("name", name, sizeof(name));
		Store_PrintItemMessageAll(client, "Player purchased", quality, name, item.GetInt("n"));
		delete item;
	}
	delete items;
}
