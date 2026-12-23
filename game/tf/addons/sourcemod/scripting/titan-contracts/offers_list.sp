// titan-contracts: the Contract market page and the side contracts list
// (#1269; legacy titan/contract/contracker_limited.sp). Offers come from
// GET /contracts/offers (grouped by contract, authors). It is the same for every
// player, so it is kept here in memory and the menus draw from it at once; a
// view older than CONTRACT_OFFERS_FRESH asks again in the background and redraws
// the open menu if the answer changed (#41). Side contracts (solo daily extras)
// are listed from the Daily page and left out of the market and its counts.
// One contract's detail and confirm menu: offers.sp.

/* ------------------------------- offers memory ------------------------------ */

/** Details asked ahead when a list opens (one menu page). */
#define OFFERS_PREFETCH 7

static const char s_ViewNames[][] = { "contract", "contract", "contract-offers", "contract-list", "contract-detail" };

static JSONArray s_Authors;    // last good /contracts/offers "authors" (owned), null = none
static JSONArray s_Offers;     // its "offers" (owned), null = none
static int s_iMarket;          // open offers on the market (side contracts left out)
static int s_iOffersHash;      // what its rows say, to tell a changed answer
static bool s_bHaveOffers;     // a good answer is in memory
static float s_fOffersAt;      // GetEngineTime() of that answer
static float s_fOffersAsked;   // a request in flight since, 0.0 = none
static bool s_bOffersAgain;    // a live answer was wanted while one was in flight

static int Offers_HashRows(JSONArray offers, int total)
{
	int hash = total;
	char text[48];
	for (int i = 0; offers != null && i < offers.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(offers.Get(i));
		if (row == null)
		{
			continue;
		}
		text[0] = '\0';
		row.GetString("offerId", text, sizeof(text));
		hash = Offers_Hash(hash, text);
		text[0] = '\0';
		row.GetString("contractId", text, sizeof(text));
		hash = Offers_Hash(hash, text);
		hash = hash * 31 + row.GetInt("available");
		delete row;
	}
	return hash;
}

/** A side contract's row: listed on the Daily page, not on the market (#1269). */
static bool Offers_IsSide(JSONObject row)
{
	char category[16];
	return row.HasKey("category") && row.GetString("category", category, sizeof(category)) && StrEqual(category, "side");
}

/**
 * Open offers on the market, side contracts left out. perAuthor (null = not
 * needed): how many of them each author gives.
 */
static int Offers_CountMarket(JSONArray offers, StringMap perAuthor)
{
	int total = 0;
	char author[64];
	for (int i = 0; offers != null && i < offers.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(offers.Get(i));
		if (row == null)
		{
			continue;
		}
		if (!Offers_IsSide(row))
		{
			int available = row.GetInt("available");
			total += available;
			if (perAuthor != null)
			{
				int count = 0;
				row.GetString("author", author, sizeof(author));
				TitanAPI_SanitizeRemoteText(author, sizeof(author));
				perAuthor.GetValue(author, count);
				perAuthor.SetValue(author, count + available);
			}
		}
		delete row;
	}
	return total;
}

/** Precache the accept voice lines of the offered contracts before anyone accepts (#328). */
static void Offers_LearnSounds(JSONArray offers)
{
	char sound[CONTRACT_SOUND_MAX];
	for (int i = 0; offers != null && i < offers.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(offers.Get(i));
		if (row == null)
		{
			continue;
		}
		if (row.HasKey("acceptSound") && row.GetString("acceptSound", sound, sizeof(sound)))
		{
			Contracts_LearnAcceptSound(sound);
		}
		delete row;
	}
}

/**
 * Ask /contracts/offers in the background when memory is missing or older than
 * CONTRACT_OFFERS_FRESH. live: skip every cache (an accept just changed it).
 */
void Offers_Revalidate(bool live = false)
{
	if (!g_bApi)
	{
		return;
	}
	float now = GetEngineTime();
	if (s_fOffersAsked > 0.0 && now - s_fOffersAsked < CONTRACT_REQUEST_TIMEOUT)
	{
		s_bOffersAgain = s_bOffersAgain || live;
		return;
	}
	if (!live && s_bHaveOffers && now - s_fOffersAt < float(CONTRACT_OFFERS_FRESH))
	{
		return;
	}
	s_fOffersAsked = now;
	TitanAPI_Get("/contracts/offers", null, Offers_OnFetched, 0, CONTRACT_OFFERS_CACHE, 0, live ? 0 : CONTRACT_OFFERS_FRESH);
}

public void Offers_OnFetched(int httpStatus, JSON body, const char[] error, any data)
{
	if (s_fOffersAsked > 0.0)
	{
		TitanPerf_Log("contract", "bg", s_fOffersAsked);
	}
	s_fOffersAsked = 0.0;
	bool changed = false;
	if (httpStatus == 200 && body != null)
	{
		// Get() hands out owned references: kept until the next good answer.
		JSONObject root = view_as<JSONObject>(body);
		JSONArray offers = root.HasKey("offers") ? view_as<JSONArray>(root.Get("offers")) : null;
		int total = root.HasKey("total") ? root.GetInt("total") : 0;
		int hash = Offers_HashRows(offers, total);
		Offers_LearnSounds(offers);
		changed = !s_bHaveOffers || hash != s_iOffersHash;
		delete s_Authors;
		delete s_Offers;
		s_Authors = root.HasKey("authors") ? view_as<JSONArray>(root.Get("authors")) : null;
		s_Offers = offers;
		s_iMarket = Offers_CountMarket(offers, null);
		s_iOffersHash = hash;
		s_bHaveOffers = true;
		s_fOffersAt = GetEngineTime();
	}
	// A failed answer keeps the last good one; players who waited see it, or the empty menus as before.
	for (int client = 1; client <= MaxClients; client++)
	{
		int view = g_iWaiting[client];
		if (view >= CONTRACT_VIEW_MAIN && view <= CONTRACT_VIEW_LIST)
		{
			g_iWaiting[client] = CONTRACT_VIEW_NONE;
			if (Titan_HideLoading(client))
			{
				Offers_Draw(client, view, false);
				TitanPerf_Log(s_ViewNames[view], "api", g_fWaitingAt[client]);
			}
		}
		else if (changed && g_hShown[client] != null && g_iShown[client] >= CONTRACT_VIEW_MAIN && g_iShown[client] <= CONTRACT_VIEW_LIST)
		{
			Offers_Draw(client, g_iShown[client], true);
		}
	}
	if (s_bOffersAgain)
	{
		s_bOffersAgain = false;
		Offers_Revalidate(true);
	}
}

/** Show an offer view from memory; only when nothing is in memory yet wait for the first answer. */
void Offers_Open(int client, int view, const char[] loading, float started)
{
	if (!s_bHaveOffers && g_bApi)
	{
		g_iWaiting[client] = view;
		g_fWaitingAt[client] = started;
		Titan_ShowLoading(client, loading);
		Offers_Revalidate();
		return;
	}
	g_iWaiting[client] = CONTRACT_VIEW_NONE;
	Titan_ResetLoading(client);
	Offers_Draw(client, view, false);
	TitanPerf_Log(s_ViewNames[view], "cache", started);
	Offers_Revalidate();
}

/** quiet: a background redraw of the open menu (no sound). */
static void Offers_Draw(int client, int view, bool quiet)
{
	if (view == CONTRACT_VIEW_MAIN)
	{
		ConTracker_Main(client, s_iMarket, quiet);
	}
	else if (view == CONTRACT_VIEW_AUTHORS)
	{
		Offers_DrawAuthors(client, quiet);
	}
	else if (view == CONTRACT_VIEW_LIST)
	{
		Offers_DrawList(client, quiet);
	}
}

/**
 * An offer view is on screen (call after its Display succeeded). Callers keep
 * `menu.Display` themselves: leak-check only accepts that hand-off.
 */
void Offers_Shown(int client, Menu menu, int view)
{
	g_hShown[client] = menu;
	g_iShown[client] = view;
}

/** MenuAction_End of an offer view (it has no client): forget it. */
void Offers_Closed(Menu menu)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_hShown[client] == menu)
		{
			g_hShown[client] = null;
			g_iShown[client] = CONTRACT_VIEW_NONE;
		}
	}
}

/** OnPluginEnd: free the memory. */
void Offers_Free()
{
	delete s_Authors;
	delete s_Offers;
	s_bHaveOffers = false;
	Offers_FreeDetails();
}

/* ---------------------------------- market ---------------------------------- */

/** The Contract market page: who gives contracts right now. */
void Offers_Authors(int client)
{
	Offers_Open(client, CONTRACT_VIEW_AUTHORS, "Loading contracts", GetEngineTime());
}

static void Offers_DrawAuthors(int client, bool quiet)
{
	Menu menu = new Menu(Offers_AuthorsHandler);
	TitanMenu_SetTitle(menu, "Contracts -> Contract market", "First come, first served.");
	if (!quiet)
	{
		EmitSoundToClient(client, SND_CYOA_OPEN);
	}
	JSONArray authors = s_Authors;
	if (authors != null && s_iMarket > 0)
	{
		menu.AddItem("#tutorial", "How the market works");
		StringMap counts = new StringMap();
		Offers_CountMarket(s_Offers, counts);
		char author[64], fit[64], line[96];
		for (int i = 0; i < authors.Length; i++)
		{
			JSONObject row = view_as<JSONObject>(authors.Get(i));
			if (row == null)
			{
				continue;
			}
			row.GetString("author", author, sizeof(author));
			TitanAPI_SanitizeRemoteText(author, sizeof(author));
			delete row;
			int count = 0;
			if (!counts.GetValue(author, count) || count <= 0)
			{
				continue; // gives side contracts only
			}
			TitanMenu_Fit(fit, sizeof(fit), author, TITAN_MENU_WIDTH - 5);
			if (count > 1)
			{
				Format(line, sizeof(line), "%s x%d", fit, count);
			}
			else
			{
				strcopy(line, sizeof(line), fit);
			}
			menu.AddItem(author, line);
		}
		delete counts;
	}
	else
	{
		menu.AddItem("", "None open. Check back later.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	if (menu.Display(client, MENU_TIME_FOREVER))
	{
		Offers_Shown(client, menu, CONTRACT_VIEW_AUTHORS);
	}
}

public int Offers_AuthorsHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char item[64];
		menu.GetItem(param, item, sizeof(item));
		if (StrEqual(item, "#tutorial"))
		{
			Offers_Tutorial(client);
		}
		else
		{
			strcopy(g_sAuthor[client], sizeof(g_sAuthor[]), item);
			g_bSideList[client] = false;
			Offers_List(client);
		}
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		ConTracker_Open(client);
	}
	else if (action == MenuAction_End)
	{
		Offers_Closed(menu);
		delete menu;
	}
	return 0;
}

/* --------------------------- one author / side list ------------------------- */

/** The side contracts, from the Daily contracts page (#1269). */
void Offers_Side(int client)
{
	g_bSideList[client] = true;
	Offers_List(client);
}

/** The list the player came from: one author's contracts, or the side contracts. */
void Offers_List(int client)
{
	Offers_Open(client, CONTRACT_VIEW_LIST, "Loading contracts", GetEngineTime());
}

/** "★★ [S] Rocket Rumble x2": one list line of TITAN_MENU_WIDTH. */
static void Offers_Line(JSONObject row, char[] out, int maxlen)
{
	char name[96], fit[64], stars[32], rank[24], stamp[8], head[16], tail[16];
	row.GetString("name", name, sizeof(name));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	int level = row.GetInt("level");
	Objective_Stars(level, stars, sizeof(stars));
	head[0] = '\0';
	if (Format_Rank(row, rank, sizeof(rank), stamp, sizeof(stamp)))
	{
		FormatEx(head, sizeof(head), "[%s] ", stamp);
	}
	tail[0] = '\0';
	int available = row.GetInt("available");
	if (available > 1)
	{
		FormatEx(tail, sizeof(tail), " x%d", available);
	}
	// The stars are three bytes each: count them, not their bytes.
	int width = TITAN_MENU_WIDTH - (level > 10 ? 10 : level) - 1 - strlen(head) - strlen(tail);
	TitanMenu_Fit(fit, sizeof(fit), name, width < 12 ? 12 : width);
	FormatEx(out, maxlen, "%s %s%s%s", stars, head, fit, tail);
}

static void Offers_DrawList(int client, bool quiet)
{
	Menu menu = new Menu(Offers_ListHandler);
	bool side = g_bSideList[client];
	char author[64], line[128];
	if (side)
	{
		TitanMenu_SetTitle(menu, "Daily contracts -> Side contracts", "Solo extras, a few per day.");
	}
	else
	{
		char from[80];
		FormatEx(from, sizeof(from), "From %s", g_sAuthor[client]);
		TitanMenu_Fit(line, sizeof(line), from);
		TitanMenu_SetTitle(menu, "Contracts -> Contract market", line);
	}
	if (!quiet)
	{
		EmitSoundToClient(client, SND_CYOA_OPEN);
	}
	JSONArray offers = s_Offers;
	int prefetched = 0;
	char id[32];
	for (int i = 0; offers != null && i < offers.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(offers.Get(i));
		if (row == null)
		{
			continue;
		}
		bool listed = Offers_IsSide(row) == side;
		if (listed && !side)
		{
			row.GetString("author", author, sizeof(author));
			TitanAPI_SanitizeRemoteText(author, sizeof(author));
			listed = StrEqual(author, g_sAuthor[client]);
		}
		if (listed)
		{
			row.GetString("contractId", id, sizeof(id));
			Offers_Line(row, line, sizeof(line));
			menu.AddItem(id, line);
			// The player picks one of these next: have its detail in memory by then.
			if (prefetched < OFFERS_PREFETCH)
			{
				Offers_FetchDetail(id);
				prefetched++;
			}
		}
		delete row;
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "None open. Check back later.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	if (menu.Display(client, MENU_TIME_FOREVER))
	{
		Offers_Shown(client, menu, CONTRACT_VIEW_LIST);
	}
}

public int Offers_ListHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		menu.GetItem(param, g_sDetailContract[client], sizeof(g_sDetailContract[]));
		Offers_Detail(client);
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		if (g_bSideList[client])
		{
			ConTracker_OpenPage(client, "daily");
		}
		else
		{
			Offers_Authors(client);
		}
	}
	else if (action == MenuAction_End)
	{
		Offers_Closed(menu);
		delete menu;
	}
	return 0;
}
