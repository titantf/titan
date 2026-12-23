// titan-items: one Outpost listing in full (#1379), and `!trade` (#1372).
//
// The details show both sides with quantities, Unusual effects and prices
// (GET /outpost/:kind/:id), and act on the listing: its page in the MOTD, the
// trader's Steam trade offer link, their Steam profile, or a trade request when
// they are on this server. `!trade` opens the page of the last trade ad of this
// server (outpost_ads.sp), `!trade <name>` that player's latest listing.

/** Both sides, wrapped: 20 items each with a name, a quantity and a price. */
#define OUTPOST_DETAIL_LEN 3072
/** Listing text on one page, so that it fits above the keys. */
#define OUTPOST_DETAIL_BYTES 240
#define OUTPOST_DETAIL_WIDTH 40
#define OUTPOST_TITLE_NAME_BYTES 24

enum OutpostAction
{
	OutpostDo_None = 0,
	OutpostDo_Page,     // the listing on titan.tf
	OutpostDo_Offer,    // the trader's Steam trade offer link
	OutpostDo_Profile,  // the trader on Steam: add or message
	OutpostDo_Request   // the trader is on this server: ask to trade
}
#define OUTPOST_ACTION_KEYS 5

enum struct OutpostDetail
{
	char link[96];
	char offerUrl[160];
	char traderId[24];
	char trader[OUTPOST_TITLE_NAME_BYTES + 1];
	bool titan;
	int page;       // of the text, from 0
	int pages;
	/** `!trade`: open the listing's page as soon as it is read. */
	bool openPage;
	/** `!trade`: the ad's listing may be gone, then the newest one opens. */
	bool orNewest;
	/** `!trade <name>`: only that player's listing will do. */
	bool named;
	float since;    // when it was asked for (titan-perf)
}

static OutpostDetail g_Detail[MAXPLAYERS + 1];
static char g_sDetailText[MAXPLAYERS + 1][OUTPOST_DETAIL_LEN];
static OutpostAction g_DetailKeys[MAXPLAYERS + 1][OUTPOST_ACTION_KEYS + 1];

void OutpostDetails_Init()
{
	RegConsoleCmd("sm_trade", Command_Trade, "Open the latest trade ad of this server, or a player's latest trade listing: sm_trade [name]");
}

void OutpostDetails_OnClientDisconnect(int client)
{
	OutpostDetail fresh;
	g_Detail[client] = fresh;
	g_sDetailText[client][0] = '\0';
}

public Action Command_Trade(int client, int args)
{
	if (!Items_IsHuman(client))
	{
		return Plugin_Handled;
	}
	g_Detail[client].since = GetEngineTime();
	char ref[OUTPOST_REF_LEN], steamId[24];
	if (args > 0)
	{
		char name[MAX_NAME_LENGTH];
		GetCmdArgString(name, sizeof(name));
		StripQuotes(name);
		TrimString(name);
		int trader = FindTarget(client, name, true, false); // says why when nobody fits
		if (trader == -1)
		{
			return Plugin_Handled;
		}
		if (!g_bApi || !TitanAPI_GetSteamId64(trader, steamId, sizeof(steamId)))
		{
			Items_Unavailable(client);
			return Plugin_Handled;
		}
		OutpostDetails_Newest(client, steamId);
	}
	else if (OutpostAds_Last(ref, sizeof(ref)))
	{
		OutpostDetails_Read(client, ref, true, true);
	}
	else
	{
		OutpostDetails_Newest(client, "");
	}
	return Plugin_Handled;
}

/** A listing picked from the list. */
void OutpostDetails_Open(int client, const char[] ref)
{
	OutpostDetails_Read(client, ref, false, false);
}

static void OutpostDetails_Read(int client, const char[] ref, bool openPage, bool orNewest)
{
	if (!g_bApi)
	{
		Items_Unavailable(client);
		return;
	}
	g_Detail[client].openPage = openPage;
	g_Detail[client].orNewest = orNewest;
	if (!openPage)
	{
		g_Detail[client].since = GetEngineTime();
	}
	char path[64];
	Format(path, sizeof(path), "/outpost/%s", ref);
	Items_Loading(client);
	TitanAPI_Get(path, null, OutpostDetails_OnListing, Items_RequestData(client));
}

/** The latest listing of a player, or of everyone for "". */
static void OutpostDetails_Newest(int client, const char[] steamId)
{
	if (!g_bApi)
	{
		Items_Unavailable(client);
		return;
	}
	g_Detail[client].named = steamId[0] != '\0';
	Items_Loading(client);
	StringMap query = new StringMap();
	query.SetString("limit", "5"); // the first may be sold out and left out
	if (steamId[0] != '\0')
	{
		query.SetString("trader", steamId);
	}
	TitanAPI_Get("/outpost", query, OutpostDetails_OnNewest, Items_RequestData(client));
	delete query;
}

public void OutpostDetails_OnNewest(int status, JSON body, const char[] error, any data)
{
	int client = Items_RequestClient(data);
	if (client == 0 || !Titan_HideLoading(client))
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Items_Unavailable(client);
		return;
	}
	char ref[OUTPOST_REF_LEN];
	JSONArray rows = view_as<JSONArray>(view_as<JSONObject>(body).Get("items"));
	if (rows != null && rows.Length > 0)
	{
		JSONObject row = view_as<JSONObject>(rows.Get(0));
		Outpost_Ref(row, ref, sizeof(ref));
		delete row;
	}
	delete rows;
	if (ref[0] == '\0')
	{
		PrintToChat(client, "%s %s", CHAT_TAG, g_Detail[client].named
			? "This player has no open trade listing." : "There are no open trade listings right now.");
		return;
	}
	OutpostDetails_Read(client, ref, true, false);
}

public void OutpostDetails_OnListing(int status, JSON body, const char[] error, any data)
{
	int client = Items_RequestClient(data);
	if (client == 0 || !Titan_HideLoading(client))
	{
		return;
	}
	if (status == 404)
	{
		if (g_Detail[client].orNewest)
		{
			OutpostDetails_Newest(client, "");
			return;
		}
		PrintToChat(client, "%s This listing is no longer open.", CHAT_TAG);
		if (!g_Detail[client].openPage)
		{
			Outpost_Return(client);
		}
		return;
	}
	if (status != 200 || body == null)
	{
		Items_Unavailable(client);
		return;
	}
	TitanPerf_Log(g_Detail[client].openPage ? "trade" : "outpost", "api", g_Detail[client].since);
	OutpostDetails_Keep(client, view_as<JSONObject>(body));
	OutpostDetails_Panel(client);
	if (g_Detail[client].openPage)
	{
		OutpostDetails_OpenPage(client);
		if (g_Detail[client].offerUrl[0] != '\0')
		{
			PrintToChat(client, "%s Steam trade offer: %s%s", CHAT_TAG, C_BLUE, g_Detail[client].offerUrl);
		}
	}
}

/* ---------------------------------- text ---------------------------------- */

/** Copies the answer: it is only valid during the callback. */
static void OutpostDetails_Keep(int client, JSONObject listing)
{
	char kind[8], name[MAX_NAME_LENGTH * 2];
	listing.GetString("kind", kind, sizeof(kind));
	g_Detail[client].titan = StrEqual(kind, "titan");
	g_Detail[client].page = 0;
	listing.GetString("link", g_Detail[client].link, sizeof(OutpostDetail::link));
	listing.GetString("steamOfferUrl", g_Detail[client].offerUrl, sizeof(OutpostDetail::offerUrl));
	g_Detail[client].traderId[0] = '\0';
	JSONObject trader = view_as<JSONObject>(listing.Get("trader"));
	if (trader != null)
	{
		trader.GetString("name", name, sizeof(name));
		trader.GetString("steamId", g_Detail[client].traderId, sizeof(OutpostDetail::traderId));
		delete trader;
	}
	Outpost_Clean(name, sizeof(name), OUTPOST_TITLE_NAME_BYTES);
	strcopy(g_Detail[client].trader, sizeof(OutpostDetail::trader), name);

	char posted[32], bumped[32];
	int postedAt = listing.GetInt("postedAt");
	int bumpedAt = listing.GetInt("bumpedAt");
	Titan_TimeAgo(postedAt, TitanAPI_Now(), posted, sizeof(posted));
	Titan_TimeAgo(bumpedAt, TitanAPI_Now(), bumped, sizeof(bumped));
	g_sDetailText[client][0] = '\0';
	OutpostDetails_Side(client, listing, "has", "Has");
	OutpostDetails_Side(client, listing, "wants", "Wants");
	Format(name, sizeof(name), "Posted %s", posted);
	OutpostDetails_Line(client, name);
	if (bumpedAt > postedAt)
	{
		Format(name, sizeof(name), "Bumped %s", bumped);
		OutpostDetails_Line(client, name);
	}
}

/** "Has: 67 keys", then "- 2x Item (3 ref each)" for every line of the side. */
static void OutpostDetails_Side(int client, JSONObject listing, const char[] key, const char[] label)
{
	JSONObject side = view_as<JSONObject>(listing.Get(key));
	if (side == null)
	{
		return;
	}
	char name[OUTPOST_TEXT_LEN], price[48], line[OUTPOST_TEXT_LEN + 80];
	side.GetString("total", price, sizeof(price));
	Format(line, sizeof(line), price[0] == '\0' ? "%s:" : "%s: %s", label, price);
	OutpostDetails_Line(client, line);
	JSONArray lines = view_as<JSONArray>(side.Get("lines"));
	int count = lines == null ? 0 : lines.Length;
	for (int i = 0; i < count; i++)
	{
		JSONObject row = view_as<JSONObject>(lines.Get(i));
		row.GetString("name", name, sizeof(name));
		row.GetString("price", price, sizeof(price));
		int quantity = row.GetInt("quantity");
		delete row;
		Outpost_Clean(name, sizeof(name), sizeof(name) - 1);
		if (quantity > 1)
		{
			Format(line, sizeof(line), "- %dx %s", quantity, name);
		}
		else
		{
			Format(line, sizeof(line), "- %s", name);
		}
		if (price[0] != '\0')
		{
			Format(line, sizeof(line), "%s (%s)", line, price);
		}
		OutpostDetails_Line(client, line);
	}
	delete lines;
	delete side;
}

static void OutpostDetails_Line(int client, const char[] line)
{
	char wrapped[OUTPOST_TEXT_LEN * 2];
	Titan_WrapText(line, wrapped, sizeof(wrapped), OUTPOST_DETAIL_WIDTH);
	if (g_sDetailText[client][0] != '\0')
	{
		StrCat(g_sDetailText[client], OUTPOST_DETAIL_LEN, "\n");
	}
	StrCat(g_sDetailText[client], OUTPOST_DETAIL_LEN, wrapped);
}

/* ---------------------------------- panel --------------------------------- */

static void OutpostDetails_Panel(int client)
{
	char text[OUTPOST_DETAIL_BYTES + 8], path[64];
	int page = g_Detail[client].page;
	int pages = Titan_TextPage(g_sDetailText[client], OUTPOST_DETAIL_BYTES, page, text, sizeof(text));
	g_Detail[client].page = page;
	g_Detail[client].pages = pages;
	Format(path, sizeof(path), "Outpost -> %s", g_Detail[client].trader);
	Panel panel = TitanMenu_Page(path, page + 1, pages);
	panel.DrawText(text);
	panel.DrawText(" ");
	for (int i = 0; i <= OUTPOST_ACTION_KEYS; i++)
	{
		g_DetailKeys[client][i] = OutpostDo_None;
	}
	int key = 1;
	char ownId[24];
	bool own = TitanAPI_GetSteamId64(client, ownId, sizeof(ownId)) && StrEqual(ownId, g_Detail[client].traderId);
	// An offer on a titan listing is made on its page, on a TF2 listing on Steam.
	OutpostDetails_Item(client, panel, key, OutpostDo_Page,
		g_Detail[client].titan && !own ? "Open the listing, make an offer" : "Open the listing");
	if (!own)
	{
		if (g_Detail[client].offerUrl[0] != '\0')
		{
			OutpostDetails_Item(client, panel, key, OutpostDo_Offer, "Steam trade offer");
		}
		if (g_Detail[client].traderId[0] != '\0')
		{
			OutpostDetails_Item(client, panel, key, OutpostDo_Profile, "Add or message on Steam");
		}
		if (OutpostDetails_TraderHere(client) != 0)
		{
			OutpostDetails_Item(client, panel, key, OutpostDo_Request, "Send a trade request");
		}
	}
	TitanMenu_PageEnd(panel, true, page + 1 < pages);
	panel.Send(client, OutpostDetails_Handler, MENU_TIME_FOREVER);
	delete panel;
}

static void OutpostDetails_Item(int client, Panel panel, int &key, OutpostAction action, const char[] label)
{
	panel.CurrentKey = key;
	panel.DrawItem(label);
	g_DetailKeys[client][key] = action;
	key++;
}

/** The listing's trader when they are on this server and not `client`, or 0. */
static int OutpostDetails_TraderHere(int client)
{
	if (!g_bApi || g_Detail[client].traderId[0] == '\0')
	{
		return 0;
	}
	int trader = TitanAPI_FindClientBySteamId64(g_Detail[client].traderId);
	return trader != client && Items_IsHuman(trader) ? trader : 0;
}

public int OutpostDetails_Handler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Items_IsHuman(client))
	{
		return 0;
	}
	if (key == TITAN_MENU_KEY_BACK && g_Detail[client].page == 0)
	{
		Outpost_Return(client);
		return 0;
	}
	if (key == TITAN_MENU_KEY_BACK || key == TITAN_MENU_KEY_NEXT)
	{
		g_Detail[client].page += key == TITAN_MENU_KEY_NEXT ? 1 : -1;
		OutpostDetails_Panel(client);
		return 0;
	}
	if (key < 1 || key > OUTPOST_ACTION_KEYS)
	{
		return 0;
	}
	OutpostAction chosen = g_DetailKeys[client][key];
	if (chosen == OutpostDo_Request)
	{
		int trader = OutpostDetails_TraderHere(client);
		if (trader != 0)
		{
			Trade_Send(client, trader);
		}
		else
		{
			PrintToChat(client, "%s The trader has left the server.", CHAT_TAG);
		}
	}
	else if (chosen == OutpostDo_Page)
	{
		OutpostDetails_OpenPage(client);
	}
	else if (chosen == OutpostDo_Offer)
	{
		OutpostDetails_OpenSteam(client, "Trade", g_Detail[client].offerUrl);
	}
	else if (chosen == OutpostDo_Profile)
	{
		char url[96];
		Format(url, sizeof(url), "https://steamcommunity.com/profiles/%s", g_Detail[client].traderId);
		OutpostDetails_OpenSteam(client, "Steam", url);
	}
	OutpostDetails_Panel(client); // still there when the page is closed
	return 0;
}

static void OutpostDetails_OpenPage(int client)
{
	Items_OpenWeb(client, "Outpost", g_Detail[client].link);
}

/** A Steam page in the MOTD, and its address in chat for the player's own browser. */
static void OutpostDetails_OpenSteam(int client, const char[] title, const char[] url)
{
	Titan_ShowMOTD(client, title, url);
	PrintToChat(client, "%s %s%s", CHAT_TAG, C_BLUE, url);
}
