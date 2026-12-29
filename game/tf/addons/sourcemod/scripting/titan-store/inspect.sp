// titan-store: item panel (legacy titan/item/shop/inspect.sp): description,
// cost of 1x / 5x (−5 %) / 10x (−15 %) at the sale price, purchase buttons
// enabled when the wallet covers them, "Add to Cart", "Open cart", back to the list.
// The name and text are wrapped (titan/common/wrap, #1104); a text longer than
// the panel has room for is shown in pages, key 7 turns them.

#define INSPECT_CACHE_SECONDS 3600
/** Served locally while this young (titan-api freshSeconds): no round trip. */
#define INSPECT_FRESH_SECONDS 300
#define INSPECT_TEXT_LEN 1024
#define INSPECT_COST_LEN 96
/** Bytes SourceMod adds to a key's label: "->N. label\n". */
#define INSPECT_KEY_BYTES 6
/**
 * Panel bytes of the keys below the three costs: "Add to Cart", "Open cart",
 * "[More text n/n]", "[< Back]", "[>]" and "[X]".
 */
#define INSPECT_KEYS_BYTES 105
/** Of those, what "Add to Cart", "Open cart" and "[< Back]" may take; a longer language leaves less text. */
#define INSPECT_LABELS_BYTES 46

// Descriptions read before (item id → text, id → GetEngineTime of the read):
// the panel is drawn at once from the catalog and this text (#41); an
// unknown or old text is read behind it and the panel redrawn if it changed.
static StringMap s_Texts;
static StringMap s_TextAt;
// Our panel is still on the player's screen (a redraw must not pop it back up).
static bool s_bPanelOpen[MAXPLAYERS + 1];
// Page of the text on that panel, from 0.
static int s_iTextPage[MAXPLAYERS + 1];
// Price of one and currency on that panel: the catalog can change under it.
static int s_iShownPrice[MAXPLAYERS + 1];
static int s_iShownCurrency[MAXPLAYERS + 1];

/** The description kept for `id`; `stale` when older than INSPECT_FRESH_SECONDS. */
static bool Inspect_GetText(const char[] id, char[] text, int maxlen, bool &stale)
{
	float at;
	if (s_Texts == null || !s_Texts.GetString(id, text, maxlen) || !s_TextAt.GetValue(id, at))
	{
		text[0] = '\0';
		stale = true;
		return false;
	}
	stale = GetEngineTime() - at >= float(INSPECT_FRESH_SECONDS);
	return true;
}

static void Inspect_SetText(const char[] id, const char[] text)
{
	if (s_Texts == null)
	{
		s_Texts = new StringMap();
		s_TextAt = new StringMap();
	}
	s_Texts.SetString(id, text);
	s_TextAt.SetValue(id, GetEngineTime());
}

/** The catalog changed this item: read its description again next time. */
void Inspect_Forget(const char[] id)
{
	if (s_Texts != null)
	{
		s_Texts.Remove(id);
		s_TextAt.Remove(id);
	}
}

/** A full catalog sync: every description is read again. */
void Inspect_ForgetAll()
{
	if (s_Texts != null)
	{
		s_Texts.Clear();
		s_TextAt.Clear();
	}
}

/**
 * TitanAPI_SanitizeRemoteText line by line: it drops every control byte, so
 * on the whole text it glued "Line one\nLine two" into "Line oneLine two"
 * (#1257). The description's real "\n" breaks are kept for the wrap.
 */
static void Inspect_SanitizeLines(char[] text, int maxlen)
{
	// One line at a time (no line array on the plugin's small stack).
	char[] source = new char[maxlen];
	strcopy(source, maxlen, text);
	text[0] = '\0';
	char line[INSPECT_TEXT_LEN];
	int start = 0;
	for (;;)
	{
		int end = start;
		while (source[end] != '\0' && source[end] != '\n')
		{
			end++;
		}
		int size = end - start + 1;
		strcopy(line, size < sizeof(line) ? size : sizeof(line), source[start]);
		TitanAPI_SanitizeRemoteText(line, sizeof(line));
		if (start > 0)
		{
			StrCat(text, maxlen, "\n");
		}
		StrCat(text, maxlen, line);
		if (source[end] == '\0')
		{
			break;
		}
		start = end + 1;
	}
}

void Inspect_ResetClient(int client)
{
	s_bPanelOpen[client] = false;
	s_iTextPage[client] = 0;
}

/** `fromCart`: opened from !cart, so Back returns there. */
void Inspect_Show(int client, const char[] id, bool fromCart = false)
{
	float started = GetEngineTime();
	g_bItemFromCart[client] = fromCart;
	CatalogItem item;
	if (!Catalog_Find(id, item))
	{
		Titan_PrintToChat(client, "%t", "Item left the shop");
		Menus_Back(client);
		return;
	}
	strcopy(g_sSelected[client], sizeof(g_sSelected[]), id);
	if (g_cvPreview.BoolValue && CommandExists("sm_preview"))
	{
		// legacy PreviewItem(): the preview itself belongs to titan-items
		FakeClientCommandEx(client, "sm_preview %s", id);
	}
	char description[INSPECT_TEXT_LEN];
	bool stale;
	bool known = Inspect_GetText(id, description, sizeof(description), stale);
	int serial = ++g_iInspectSerial[client];
	s_iTextPage[client] = 0;
	// Opens without a request: a cancelled wait before must not block it.
	Titan_ResetLoading(client);
	Inspect_Panel(client, id, description);
	TitanPerf_Log("inspect", "cache", started);
	if (known && !stale)
	{
		return;
	}
	char path[64];
	Format(path, sizeof(path), "/catalog/items/%s", id);
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(serial);
	pack.WriteFloat(started);
	pack.WriteString(id);
	pack.WriteString(description);
	TitanAPI_Get(path, null, Inspect_OnDetail, pack, INSPECT_CACHE_SECONDS, 0, INSPECT_FRESH_SECONDS);
}

public void Inspect_OnDetail(int httpStatus, JSON body, const char[] error, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int serial = pack.ReadCell();
	float started = pack.ReadFloat();
	char id[STORE_ID_LEN], shown[INSPECT_TEXT_LEN];
	pack.ReadString(id, sizeof(id));
	pack.ReadString(shown, sizeof(shown));
	delete pack;
	char description[INSPECT_TEXT_LEN];
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null || !root.HasKey("description"))
	{
		return; // the panel stays as drawn (without the text, as before on a failed read)
	}
	root.GetString("description", description, sizeof(description));
	Inspect_SanitizeLines(description, sizeof(description));
	// One shared explanation per item type, kept on the server (item-schema).
	char explanation[256];
	if (root.HasKey("typeExplanation"))
	{
		root.GetString("typeExplanation", explanation, sizeof(explanation));
		TitanAPI_SanitizeRemoteText(explanation, sizeof(explanation));
	}
	if (explanation[0] != '\0')
	{
		if (description[0] != '\0')
		{
			StrCat(description, sizeof(description), "\n \n");
		}
		StrCat(description, sizeof(description), explanation);
	}
	// Kept even when the player left: the next inspect of this item is instant.
	Inspect_SetText(id, description);
	// The old wait before the panel opened; nobody waits on it now.
	TitanPerf_Log("inspect", "bg", started);
	// Redraw only the same panel, still on screen, and only when the text changed.
	if (client == 0 || serial != g_iInspectSerial[client] || !s_bPanelOpen[client] || StrEqual(description, shown))
	{
		return;
	}
	Inspect_Panel(client, id, description);
}

/** "Buy 5x for $n (bulk -5%)" into `line`; returns the total in the item's currency. */
static int Inspect_CostLine(int client, const CatalogItem item, int quantity, char[] line, int maxlen)
{
	int total = Store_ItemTotal(item, quantity);
	char cost[40];
	Store_PriceText(client, item.cur, total, cost, sizeof(cost));
	int bulk = item.cur != CURRENCY_CREDITS ? 0 : quantity == 10 ? STORE_BULK_10 : (quantity == 5 ? STORE_BULK_5 : 0);
	if (item.sale > 0.0 && bulk > 0)
	{
		FormatEx(line, maxlen, "%T", "Panel buy sale bulk", client, quantity, cost, item.sale * 100.0, bulk);
	}
	else if (item.sale > 0.0)
	{
		FormatEx(line, maxlen, "%T", "Panel buy sale", client, quantity, cost, item.sale * 100.0);
	}
	else if (bulk > 0)
	{
		FormatEx(line, maxlen, "%T", "Panel buy bulk", client, quantity, cost, bulk);
	}
	else
	{
		FormatEx(line, maxlen, "%T", "Panel buy", client, quantity, cost);
	}
	return total;
}

void Inspect_Panel(int client, const char[] id, const char[] description)
{
	CatalogItem item;
	if (!Catalog_Find(id, item))
	{
		Titan_PrintToChat(client, "%t", "Item left the shop");
		return;
	}
	char display[160], kind[96], title[TITAN_PANEL_BYTES + 1], typeName[64];
	Store_DisplayName(item.quality, item.name, display, sizeof(display));
	TitanItems_TypeName(item.type, typeName, sizeof(typeName));
	// TF2 style "Level 1-100 Trail": a bought copy rolls its level on the server.
	if (item.lmin > 0 && item.lmax > item.lmin)
	{
		FormatEx(kind, sizeof(kind), "%T", "Panel level range", client, item.lmin, item.lmax, typeName);
	}
	else if (item.lmin > 0)
	{
		FormatEx(kind, sizeof(kind), "%T", "Panel level", client, item.lmin, typeName);
	}
	else
	{
		strcopy(kind, sizeof(kind), typeName);
	}
	Format(title, sizeof(title), "%s\n%s", display, kind);
	Titan_RemoveHexColors(title, sizeof(title));
	Titan_WrapText(title, title, sizeof(title));

	static const int quantities[] = { 1, 5, 10 };
	char costs[sizeof(quantities)][INSPECT_COST_LEN];
	int totals[sizeof(quantities)];
	int room = TITAN_PANEL_BYTES - (strlen(title) + 1) - INSPECT_KEYS_BYTES;
	char addRow[64], openRow[64], backRow[32];
	FormatEx(addRow, sizeof(addRow), "%T", "Panel add to cart", client);
	FormatEx(openRow, sizeof(openRow), "%T", "Panel open cart", client);
	FormatEx(backRow, sizeof(backRow), "%T", "Panel back", client);
	int labels = strlen(addRow) + strlen(openRow) + strlen(backRow);
	if (labels > INSPECT_LABELS_BYTES)
	{
		room -= labels - INSPECT_LABELS_BYTES;
	}
	for (int i = 0; i < sizeof(quantities); i++)
	{
		totals[i] = Inspect_CostLine(client, item, quantities[i], costs[i], sizeof(costs[]));
		room -= strlen(costs[i]) + INSPECT_KEY_BYTES;
	}

	// Wrapped at the panel width and its own line breaks, then the page that fits.
	static char text[INSPECT_TEXT_LEN + 576]; // static: off the plugin's small stack
	strcopy(text, sizeof(text), description);
	Titan_RemoveHexColors(text, sizeof(text));
	Titan_WrapText(text, text, sizeof(text));
	char page[TITAN_PANEL_BYTES + 1];
	int shown = s_iTextPage[client];
	int pages = Titan_TextPage(text, room, shown, page, sizeof(page));
	s_iTextPage[client] = shown;
	if (page[0] != '\0')
	{
		StrCat(title, sizeof(title), "\n");
		StrCat(title, sizeof(title), page);
	}

	int balance = 0;
	Store_ReadBalance(client, item.cur, balance);
	Panel panel = new Panel();
	Titan_PanelTitle(panel, title);
	for (int i = 0; i < sizeof(quantities); i++)
	{
		panel.DrawItem(costs[i], balance >= totals[i] ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	}
	panel.DrawItem(addRow);
	panel.DrawItem(openRow);
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	if (pages > 1)
	{
		char more[64];
		FormatEx(more, sizeof(more), "%T", "Panel more text", client, shown + 1, pages);
		panel.DrawItem(more, ITEMDRAW_CONTROL);
	}
	else
	{
		panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	}
	panel.DrawItem(backRow, ITEMDRAW_CONTROL);
	panel.DrawItem("[>]", ITEMDRAW_DISABLED);
	panel.DrawItem("[X]", ITEMDRAW_CONTROL);
	s_iShownPrice[client] = Store_UnitPrice(item);
	s_iShownCurrency[client] = item.cur;
	// Send cancels the panel on screen first (its handler clears the flag), then opens this one.
	s_bPanelOpen[client] = panel.Send(client, Inspect_PanelHandler, MENU_TIME_FOREVER);
	delete panel;
}

/** Key 7: the next page of the text; past the last page, the first again. */
static void Inspect_NextPage(int client)
{
	char description[INSPECT_TEXT_LEN];
	bool stale;
	if (!Inspect_GetText(g_sSelected[client], description, sizeof(description), stale))
	{
		Inspect_Show(client, g_sSelected[client], g_bItemFromCart[client]); // the shop was synced since: read it again
		return;
	}
	s_iTextPage[client]++;
	Inspect_Panel(client, g_sSelected[client], description);
}

/**
 * Keys 1 to 3: never more than the panel said. Purchase_Start sends the price of
 * the catalog of now, so the server cannot see that the panel is older.
 */
static void Inspect_Buy(int client, int quantity)
{
	CatalogItem item;
	if (Catalog_Find(g_sSelected[client], item)
		&& (item.cur != s_iShownCurrency[client] || Store_UnitPrice(item) > s_iShownPrice[client]))
	{
		Titan_PrintToChat(client, "%t", "Buy price changed");
		Inspect_Show(client, g_sSelected[client], g_bItemFromCart[client]);
		return;
	}
	Purchase_Start(client, g_sSelected[client], quantity);
}

public int Inspect_PanelHandler(Menu menu, MenuAction action, int client, int param)
{
	if (client > 0 && client <= MaxClients)
	{
		s_bPanelOpen[client] = false; // a key, another menu or a timeout took it away
	}
	if (action != MenuAction_Select || !Store_IsHuman(client))
	{
		return 0;
	}
	switch (param)
	{
		case 1:
		{
			Inspect_Buy(client, 1);
		}
		case 2:
		{
			Inspect_Buy(client, 5);
		}
		case 3:
		{
			Inspect_Buy(client, 10);
		}
		case 4:
		{
			Purchase_AddToCart(client, g_sSelected[client]);
		}
		case 5:
		{
			Cart_OpenFromItem(client);
		}
		case 7:
		{
			Inspect_NextPage(client);
		}
		case 8:
		{
			Menus_Back(client);
		}
	}
	return 0;
}
