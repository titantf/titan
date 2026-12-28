// titan-players: the gifts waiting for a player (#1934). `!gifts` lists what
// the player can open now, five to a page: GET /players/:id/gifts
// (services/game/players-chat/gifts). A pick opens it through the website's
// rules and shows what was in it: POST /players/:id/gifts/open. The server
// opens a gift once however often it is asked, so Retry and a second press
// are safe: they show the same gift and give nothing. Sending one is on the
// website.

#include <titan/menu>
#include <titan/perf>
#include <titan/common/wrap>

#define GIFTS_ROWS 5
#define GIFTS_KEY_SEND 6
/** On the panel of an opened gift. */
#define GIFTS_KEY_OPEN_NEXT 1
/** The API lists at most 40. */
#define GIFTS_MAX 40
#define GIFTS_ID_LEN 32
/** The API sends at most 600 characters of contents and 500 of a note. */
#define GIFTS_TEXT_LEN 1200
/** The outcome, contents and note of an opened gift; longer ends in "...". */
#define GIFTS_SHOWN_LEN 2048
/** One screen of an opened gift, and the characters of one of its lines. */
#define GIFTS_PAGE_BYTES 260
#define GIFTS_WIDTH 40

enum struct GiftRow
{
	char id[GIFTS_ID_LEN];
	char kind[16];
	char from[96];
	char label[160];
}

enum struct GiftsState
{
	int page;      // of the list, from 0
	int request;   // number of the last request: an older answer is dropped
	float since;   // when it was sent (titan-perf)
	char id[GIFTS_ID_LEN]; // the gift being opened, for Retry
	char kind[16];
	int textPage;
	int textPages;
}

static GiftsState s_Gifts[MAXPLAYERS + 1];
static ArrayList s_GiftRows[MAXPLAYERS + 1]; // of GiftRow
static char s_GiftText[MAXPLAYERS + 1][GIFTS_SHOWN_LEN]; // the opened gift, wrapped

void Gifts_Init()
{
	RegConsoleCmd("sm_gifts", Command_Gifts, "Open the gifts waiting for you, or send one.");
	RegConsoleCmd("sm_gift", Command_Gifts, "Open the gifts waiting for you, or send one.");
	RegConsoleCmd("sm_send", Command_Gifts, "Open the gifts waiting for you, or send one.");
	RegConsoleCmd("sm_transfer", Command_Gifts, "Open the gifts waiting for you, or send one.");
	AddCommandListener(Listener_GiftSend, "sm_send");
}

void Gifts_OnDisconnect(int client)
{
	delete s_GiftRows[client];
	s_GiftText[client][0] = '\0';
	GiftsState fresh;
	s_Gifts[client] = fresh;
}

/**
 * On Jump maps jse_teleport has a staff command with this name, `!send <player> <to>`. Answered here
 * first: else SourceMod tells a player who opens their gifts that the command is for admins.
 */
public Action Listener_GiftSend(int client, const char[] command, int args)
{
	if (!Players_IsHuman(client) || (args >= 2 && CheckCommandAccess(client, "sm_send", ADMFLAG_GENERIC, true)))
	{
		return Plugin_Continue;
	}
	Command_Gifts(client, args);
	return Plugin_Stop;
}

public Action Command_Gifts(int client, int args)
{
	if (Players_IsHuman(client))
	{
		s_Gifts[client].page = 0;
		Gifts_Load(client, 0);
	}
	return Plugin_Handled;
}

/** Starts a request: its number and the player, for the answer. */
static int Gifts_Ask(int client)
{
	s_Gifts[client].since = GetEngineTime();
	s_Gifts[client].request = (s_Gifts[client].request + 1) & 0x7FFF;
	return GetClientUserId(client) | (s_Gifts[client].request << 16);
}

/* ---------------------------------- list ----------------------------------- */

/** Read the list, then show it. Also "Retry" of the loading panel. */
static void Gifts_Load(int client, any data)
{
	char steamId[24], path[64];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return;
	}
	Titan_ShowLoading(client, "Loading your gifts");
	Titan_LoadingRetry(client, Gifts_Load);
	FormatEx(path, sizeof(path), "/players/%s/gifts", steamId);
	TitanAPI_Get(path, null, Gifts_OnList, Gifts_Ask(client));
}

public void Gifts_OnList(int status, JSON body, const char[] error, any data)
{
	int asked = data;
	int client = GetClientOfUserId(asked & 0xFFFF);
	if (client == 0 || (asked >>> 16) != s_Gifts[client].request || !Titan_HideLoading(client))
	{
		return;
	}
	if (status != 200 || body == null)
	{
		Titan_LoadingFailed(client, "Your gifts did not load.");
		return;
	}
	TitanPerf_Log("gifts", "api", s_Gifts[client].since);
	Gifts_Keep(client, view_as<JSONObject>(body));
	Gifts_Panel(client);
}

/** Copies the answer: it is only valid during the callback. */
static void Gifts_Keep(int client, JSONObject body)
{
	delete s_GiftRows[client];
	s_GiftRows[client] = new ArrayList(sizeof(GiftRow));
	JSONArray items = view_as<JSONArray>(body.Get("items"));
	GiftRow row;
	for (int i = 0; items != null && i < items.Length && i < GIFTS_MAX; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		item.GetString("id", row.id, sizeof(GiftRow::id));
		item.GetString("kind", row.kind, sizeof(GiftRow::kind));
		item.GetString("from", row.from, sizeof(GiftRow::from));
		item.GetString("label", row.label, sizeof(GiftRow::label));
		delete item;
		TitanAPI_SanitizeRemoteText(row.from, sizeof(GiftRow::from));
		TitanAPI_SanitizeRemoteText(row.label, sizeof(GiftRow::label));
		Titan_OneLine(row.from);
		Titan_OneLine(row.label);
		s_GiftRows[client].PushArray(row);
	}
	delete items;
}

static void Gifts_Panel(int client)
{
	int count = s_GiftRows[client].Length;
	int pages = count > 0 ? (count + GIFTS_ROWS - 1) / GIFTS_ROWS : 1;
	if (s_Gifts[client].page >= pages)
	{
		s_Gifts[client].page = pages - 1;
	}
	int page = s_Gifts[client].page;
	Panel panel = TitanMenu_Page("Gifts", page + 1, pages);

	GiftRow row;
	char line[288], shown[96];
	int first = page * GIFTS_ROWS;
	for (int i = 0; i < GIFTS_ROWS && first + i < count; i++)
	{
		s_GiftRows[client].GetArray(first + i, row);
		FormatEx(line, sizeof(line), "%s: %s", row.from, row.label);
		TitanMenu_Fit(shown, sizeof(shown), line);
		panel.CurrentKey = i + 1;
		panel.DrawItem(shown);
	}
	panel.DrawText(count > 0 ? "Pick a gift to open it." : "No gifts are waiting for you.");
	panel.CurrentKey = GIFTS_KEY_SEND;
	panel.DrawItem("Send a gift on titan.tf");
	TitanMenu_PageEnd(panel, true, page + 1 < pages);
	panel.Send(client, Gifts_PanelHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Gifts_PanelHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Players_IsHuman(client) || s_GiftRows[client] == null)
	{
		return 0;
	}
	int index = s_Gifts[client].page * GIFTS_ROWS + key - 1;
	if (key >= 1 && key <= GIFTS_ROWS && index < s_GiftRows[client].Length)
	{
		Gifts_Pick(client, index);
	}
	else if (key == GIFTS_KEY_SEND)
	{
		Motd_OpenSite(client, "/gifts");
		Gifts_Panel(client);
	}
	else if (key == TITAN_MENU_KEY_NEXT && (s_Gifts[client].page + 1) * GIFTS_ROWS < s_GiftRows[client].Length)
	{
		s_Gifts[client].page++;
		Gifts_Panel(client);
	}
	else if (key == TITAN_MENU_KEY_BACK && s_Gifts[client].page > 0)
	{
		s_Gifts[client].page--;
		Gifts_Panel(client);
	}
	else if (key == TITAN_MENU_KEY_BACK)
	{
		Today_Show(client);
	}
	return 0;
}

/* --------------------------------- open one --------------------------------- */

static void Gifts_Pick(int client, int index)
{
	GiftRow row;
	s_GiftRows[client].GetArray(index, row);
	strcopy(s_Gifts[client].id, sizeof(GiftsState::id), row.id);
	strcopy(s_Gifts[client].kind, sizeof(GiftsState::kind), row.kind);
	Gifts_Open(client, 0);
}

/** Opens the picked gift. Also "Retry": asking again gives nothing twice. */
static void Gifts_Open(int client, any data)
{
	char steamId[24], path[64];
	if (!g_bApi || GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") != FeatureStatus_Available
		|| !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Players_Reply(client, "Service temporarily unavailable.");
		return;
	}
	Titan_ShowLoading(client, "Opening your gift");
	Titan_LoadingRetry(client, Gifts_Open);
	JSONObject body = new JSONObject();
	body.SetString("id", s_Gifts[client].id);
	body.SetString("kind", s_Gifts[client].kind);
	FormatEx(path, sizeof(path), "/players/%s/gifts/open", steamId);
	TitanAPI_Post(path, body, Gifts_OnOpened, Gifts_Ask(client));
	delete body;
}

public void Gifts_OnOpened(int status, JSON body, const char[] error, any data)
{
	int asked = data;
	int client = GetClientOfUserId(asked & 0xFFFF);
	if (client == 0)
	{
		return;
	}
	char result[16], message[256];
	bool answered = status == 200 && body != null;
	if (answered)
	{
		JSONObject answer = view_as<JSONObject>(body);
		answer.GetString("status", result, sizeof(result));
		answer.GetString("message", message, sizeof(message));
		TitanAPI_SanitizeRemoteText(message, sizeof(message));
	}
	if (StrEqual(result, "opened"))
	{
		TitanPerf_Log("gift-open", "api", s_Gifts[client].since);
	}
	if ((asked >>> 16) != s_Gifts[client].request)
	{
		return; // asked again since: that answer shows the gift
	}
	if (!Titan_HideLoading(client))
	{
		// They closed the wait: the gift is theirs all the same.
		if (answered)
		{
			Players_Reply(client, "%s", message);
		}
		return;
	}
	if (!answered)
	{
		Titan_LoadingFailed(client, "titan.tf did not confirm it. Retry is safe: a gift opens once.");
		return;
	}
	Gifts_DropRow(client);
	Gifts_KeepText(client, view_as<JSONObject>(body), message);
	Gifts_TextPanel(client);
}

/** Takes the opened gift off the list, so "Open next gift" is another one. */
static void Gifts_DropRow(int client)
{
	int index = s_GiftRows[client] != null ? s_GiftRows[client].FindString(s_Gifts[client].id) : -1;
	if (index >= 0)
	{
		s_GiftRows[client].Erase(index);
	}
}

static int Gifts_Left(int client)
{
	return s_GiftRows[client] != null ? s_GiftRows[client].Length : 0;
}

/** What the panel of an opened gift says: the outcome, contents and note. */
static void Gifts_KeepText(int client, JSONObject answer, const char[] message)
{
	static char part[GIFTS_TEXT_LEN], text[GIFTS_TEXT_LEN * 2 + 512];
	strcopy(text, sizeof(text), message);
	answer.GetString("contents", part, sizeof(part));
	TitanAPI_SanitizeRemoteText(part, sizeof(part));
	Titan_OneLine(part);
	if (part[0] != '\0')
	{
		Format(text, sizeof(text), "%s\nInside: %s", text, part);
	}
	answer.GetString("note", part, sizeof(part));
	TitanAPI_SanitizeRemoteText(part, sizeof(part));
	Titan_OneLine(part);
	if (part[0] != '\0')
	{
		Format(text, sizeof(text), "%s\nNote: %s", text, part);
	}
	Titan_WrapText(text, s_GiftText[client], sizeof(s_GiftText[]), GIFTS_WIDTH);
	s_Gifts[client].textPage = 0;
}

static void Gifts_TextPanel(int client)
{
	char shown[GIFTS_PAGE_BYTES + 8];
	int page = s_Gifts[client].textPage;
	int pages = Titan_TextPage(s_GiftText[client], GIFTS_PAGE_BYTES, page, shown, sizeof(shown));
	s_Gifts[client].textPage = page;
	s_Gifts[client].textPages = pages;
	Panel panel = TitanMenu_Page("Gifts -> Gift", page + 1, pages);
	panel.DrawText(shown);
	panel.DrawText(" ");
	int left = Gifts_Left(client);
	if (left > 0)
	{
		char next[48];
		FormatEx(next, sizeof(next), "Open next gift (%d left)", left);
		panel.CurrentKey = GIFTS_KEY_OPEN_NEXT;
		panel.DrawItem(next);
	}
	TitanMenu_PageEnd(panel, true, page + 1 < pages);
	panel.Send(client, Gifts_TextHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Gifts_TextHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Players_IsHuman(client))
	{
		return 0;
	}
	if (key == GIFTS_KEY_OPEN_NEXT && Gifts_Left(client) > 0)
	{
		Gifts_Pick(client, 0);
	}
	else if (key == TITAN_MENU_KEY_NEXT && s_Gifts[client].textPage + 1 < s_Gifts[client].textPages)
	{
		s_Gifts[client].textPage++;
		Gifts_TextPanel(client);
	}
	else if (key == TITAN_MENU_KEY_BACK && s_Gifts[client].textPage > 0)
	{
		s_Gifts[client].textPage--;
		Gifts_TextPanel(client);
	}
	else if (key == TITAN_MENU_KEY_BACK)
	{
		Gifts_Load(client, 0); // without the one just opened
	}
	return 0;
}
