// titan-players: the trade offers sent to a player (#1935). `!offers` lists the
// open ones, three to a page: GET /players/:id/offers
// (services/game/players-chat/offers). A pick shows the whole offer. Accepting
// and declining ask for a Steam sign-in, which a game server cannot give, so
// the row under it opens that offer on titan.tf. Nothing here answers an offer.

#include <titan/menu>
#include <titan/perf>
#include <titan/common/time>
#include <titan/common/wrap>

#define OFFERS_ROWS 3
#define OFFERS_KEY_SITE 6
/** On the panel of one offer. */
#define OFFERS_KEY_ANSWER 1
/** The API lists at most 20. */
#define OFFERS_MAX 20
#define OFFERS_ID_LEN 32
/** The API sends at most 600 characters for a side and 500 of a message. */
#define OFFERS_SIDE_LEN 900
#define OFFERS_MESSAGE_LEN 800
/** A whole offer, wrapped; longer ends in "...". */
#define OFFERS_SHOWN_LEN 2816
/** One screen of an offer, and the characters of one of its lines. */
#define OFFERS_PAGE_BYTES 260
#define OFFERS_WIDTH 40
/** Characters of what comes and what goes in the list. */
#define OFFERS_SIDE_WIDTH 26

/** The menu that Back on the first page returns to. */
enum OffersFrom
{
	OffersFrom_Today = 0,
	OffersFrom_Pages, // "Website pages" (pages.sp)
	OffersFrom_Trade  // !to (titan-items)
}

enum struct OfferRow
{
	char id[OFFERS_ID_LEN];
	char from[96];
	char get[OFFERS_SIDE_LEN];
	char give[OFFERS_SIDE_LEN];
	char message[OFFERS_MESSAGE_LEN];
	int expiresAt;
}

enum struct OffersState
{
	OffersFrom from;
	int page;      // of the list, from 0
	int request;   // number of the last request: an older answer is dropped
	float since;   // when it was sent (titan-perf)
	bool more;     // the website has more than these
	char id[OFFERS_ID_LEN]; // the offer on the screen
	int textPage;
	int textPages;
}

static OffersState s_Offers[MAXPLAYERS + 1];
static ArrayList s_OfferRows[MAXPLAYERS + 1]; // of OfferRow
static char s_OfferText[MAXPLAYERS + 1][OFFERS_SHOWN_LEN]; // the picked offer, wrapped

void Offers_Init()
{
	RegConsoleCmd("sm_offers", Command_Offers, "See the trade offers sent to you.");
}

void Offers_OnDisconnect(int client)
{
	delete s_OfferRows[client];
	s_OfferText[client][0] = '\0';
	OffersState fresh;
	s_Offers[client] = fresh;
}

public Action Command_Offers(int client, int args)
{
	if (Players_IsHuman(client))
	{
		char from[24];
		GetCmdArgString(from, sizeof(from));
		s_Offers[client].from = StrEqual(from, "from:sm_pages") ? OffersFrom_Pages
			: StrEqual(from, "from:sm_to") ? OffersFrom_Trade : OffersFrom_Today;
		s_Offers[client].page = 0;
		Offers_Load(client, 0);
	}
	return Plugin_Handled;
}

/* ---------------------------------- list ----------------------------------- */

/** Read the list, then show it. Also "Retry" of the loading panel. */
static void Offers_Load(int client, any data)
{
	char steamId[24], path[64];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return;
	}
	Titan_ShowLoading(client, "Loading your trade offers");
	Titan_LoadingRetry(client, Offers_Load);
	s_Offers[client].since = GetEngineTime();
	s_Offers[client].request = (s_Offers[client].request + 1) & 0x7FFF;
	FormatEx(path, sizeof(path), "/players/%s/offers", steamId);
	TitanAPI_Get(path, null, Offers_OnList, GetClientUserId(client) | (s_Offers[client].request << 16));
}

public void Offers_OnList(int status, JSON body, const char[] error, any data)
{
	int asked = data;
	int client = GetClientOfUserId(asked & 0xFFFF);
	if (client == 0 || (asked >>> 16) != s_Offers[client].request || !Titan_HideLoading(client))
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Titan_LoadingFailed(client, "Your trade offers did not load.");
		return;
	}
	TitanPerf_Log("offers", "api", s_Offers[client].since);
	Offers_Keep(client, view_as<JSONObject>(body));
	Offers_Panel(client);
}

/** Copies the answer: it is only valid during the callback. */
static void Offers_Keep(int client, JSONObject body)
{
	delete s_OfferRows[client];
	s_OfferRows[client] = new ArrayList(sizeof(OfferRow));
	s_Offers[client].more = body.GetBool("more");
	JSONArray items = view_as<JSONArray>(body.Get("items"));
	static OfferRow row; // too large for the stack
	for (int i = 0; items != null && i < items.Length && i < OFFERS_MAX; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		item.GetString("id", row.id, sizeof(OfferRow::id));
		Offers_Text(item, "from", row.from, sizeof(OfferRow::from));
		Offers_Text(item, "get", row.get, sizeof(OfferRow::get));
		Offers_Text(item, "give", row.give, sizeof(OfferRow::give));
		Offers_Text(item, "message", row.message, sizeof(OfferRow::message));
		row.expiresAt = item.GetInt("expiresAt");
		delete item;
		s_OfferRows[client].PushArray(row);
	}
	delete items;
}

/** One text of an offer, on one line and safe to show. */
static void Offers_Text(JSONObject item, const char[] key, char[] out, int maxlen)
{
	out[0] = '\0';
	item.GetString(key, out, maxlen);
	TitanAPI_SanitizeRemoteText(out, maxlen);
	Titan_OneLine(out);
}

static void Offers_Panel(int client)
{
	int count = s_OfferRows[client].Length;
	int pages = count > 0 ? (count + OFFERS_ROWS - 1) / OFFERS_ROWS : 1;
	if (s_Offers[client].page >= pages)
	{
		s_Offers[client].page = pages - 1;
	}
	int page = s_Offers[client].page;
	Panel panel = TitanMenu_Page("Trade offers", page + 1, pages);

	static OfferRow row;
	char shown[128];
	int first = page * OFFERS_ROWS;
	for (int i = 0; i < OFFERS_ROWS && first + i < count; i++)
	{
		s_OfferRows[client].GetArray(first + i, row);
		TitanMenu_Fit(shown, sizeof(shown), row.from);
		panel.CurrentKey = i + 1;
		panel.DrawItem(shown);
		Offers_DrawSide(panel, "Get", row.get);
		Offers_DrawSide(panel, "Give", row.give);
	}
	if (count == 0)
	{
		panel.DrawText("No trade offers are waiting for you.");
	}
	panel.CurrentKey = OFFERS_KEY_SITE;
	panel.DrawItem(s_Offers[client].more ? "More offers on titan.tf" : "All offers on titan.tf");
	TitanMenu_PageEnd(panel, true, page + 1 < pages);
	panel.Send(client, Offers_PanelHandler, MENU_TIME_FOREVER);
	delete panel;
}

/** "   Get: 2 items and more.." under the name of who sent the offer. */
static void Offers_DrawSide(Panel panel, const char[] name, const char[] side)
{
	char shown[96], line[112];
	TitanMenu_Fit(shown, sizeof(shown), side, OFFERS_SIDE_WIDTH);
	if (side[0] == '\0')
	{
		strcopy(shown, sizeof(shown), "nothing");
	}
	FormatEx(line, sizeof(line), "   %s: %s", name, shown);
	panel.DrawText(line);
}

public int Offers_PanelHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Players_IsHuman(client) || s_OfferRows[client] == null)
	{
		return 0;
	}
	int index = s_Offers[client].page * OFFERS_ROWS + key - 1;
	if (key >= 1 && key <= OFFERS_ROWS && index < s_OfferRows[client].Length)
	{
		Offers_Pick(client, index);
	}
	else if (key == OFFERS_KEY_SITE)
	{
		Motd_OpenSite(client, "/trading");
		Offers_Panel(client);
	}
	else if (key == TITAN_MENU_KEY_NEXT && (s_Offers[client].page + 1) * OFFERS_ROWS < s_OfferRows[client].Length)
	{
		s_Offers[client].page++;
		Offers_Panel(client);
	}
	else if (key == TITAN_MENU_KEY_BACK && s_Offers[client].page > 0)
	{
		s_Offers[client].page--;
		Offers_Panel(client);
	}
	else if (key == TITAN_MENU_KEY_BACK)
	{
		Offers_Return(client);
	}
	return 0;
}

/** Back from the first page: the menu that opened the list. */
static void Offers_Return(int client)
{
	switch (s_Offers[client].from)
	{
		case OffersFrom_Pages: FakeClientCommandEx(client, "sm_pages back");
		case OffersFrom_Trade: FakeClientCommandEx(client, "sm_to from:sm_offers");
		default: Today_Show(client);
	}
}

/* -------------------------------- one offer --------------------------------- */

static void Offers_Pick(int client, int index)
{
	static OfferRow row;
	static char text[OFFERS_SIDE_LEN * 2 + OFFERS_MESSAGE_LEN + 256];
	s_OfferRows[client].GetArray(index, row);
	strcopy(s_Offers[client].id, sizeof(OffersState::id), row.id);
	FormatEx(text, sizeof(text), "From: %s\nYou get: %s\nYou give: %s", row.from,
		row.get[0] != '\0' ? row.get : "nothing", row.give[0] != '\0' ? row.give : "nothing");
	if (row.message[0] != '\0')
	{
		Format(text, sizeof(text), "%s\nMessage: %s", text, row.message);
	}
	int left = row.expiresAt - GetTime();
	if (left > 0)
	{
		char time[32];
		Titan_DurationToString(left >= 3600 ? left - left % 3600 : left, time, sizeof(time));
		Format(text, sizeof(text), "%s\nOpen for %s", text, time);
	}
	Titan_WrapText(text, s_OfferText[client], sizeof(s_OfferText[]), OFFERS_WIDTH);
	s_Offers[client].textPage = 0;
	Offers_TextPanel(client);
}

static void Offers_TextPanel(int client)
{
	char shown[OFFERS_PAGE_BYTES + 8];
	int page = s_Offers[client].textPage;
	int pages = Titan_TextPage(s_OfferText[client], OFFERS_PAGE_BYTES, page, shown, sizeof(shown));
	s_Offers[client].textPage = page;
	s_Offers[client].textPages = pages;
	Panel panel = TitanMenu_Page("Trade offers -> Offer", page + 1, pages);
	panel.DrawText(shown);
	panel.DrawText(" ");
	panel.CurrentKey = OFFERS_KEY_ANSWER;
	panel.DrawItem("Accept or decline on titan.tf");
	panel.DrawText("   You sign in with Steam there.");
	TitanMenu_PageEnd(panel, true, page + 1 < pages);
	panel.Send(client, Offers_TextHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Offers_TextHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Players_IsHuman(client))
	{
		return 0;
	}
	if (key == OFFERS_KEY_ANSWER && s_Offers[client].id[0] != '\0')
	{
		char path[64];
		FormatEx(path, sizeof(path), "/trading?offer=%s", s_Offers[client].id);
		Motd_OpenSite(client, path);
		Offers_TextPanel(client);
	}
	else if (key == TITAN_MENU_KEY_NEXT && s_Offers[client].textPage + 1 < s_Offers[client].textPages)
	{
		s_Offers[client].textPage++;
		Offers_TextPanel(client);
	}
	else if (key == TITAN_MENU_KEY_BACK && s_Offers[client].textPage > 0)
	{
		s_Offers[client].textPage--;
		Offers_TextPanel(client);
	}
	else if (key == TITAN_MENU_KEY_BACK)
	{
		Offers_Load(client, 0); // they may have answered it on the website
	}
	return 0;
}
