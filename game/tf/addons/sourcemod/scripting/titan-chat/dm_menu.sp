// titan-chat: private messages (#1967), the screens of `!dm`: the conversations (keys
// 1-5), the players on this server and a search (dm_pick.sp), one conversation (dm_talk.sp). While a
// conversation is open every chat line goes to that player and to nobody else (the
// capture of capture.sp): from the moment it is asked for, so a line typed while it
// loads stays private too. Opening a conversation marks it read on titan.tf.

#define DM_ROWS 5
#define DM_KEY_PLAYERS 6
#define DM_KEY_FIND 7
#define DM_KEY_WRITE 6
#define DM_KEY_OLDER 7
#define DM_LIST_CURSOR_LEN 208
/** The API sends at most 1,000 characters. */
#define DM_FULL_LEN 3072
/** Bytes of one line of a panel, which holds 511 in all. */
#define DM_SHOWN_LEN 54
/** One screen of a whole message, and the characters of one of its lines. */
#define DM_PAGE_BYTES 260
#define DM_PAGE_WIDTH 40

enum struct DmRow
{
	char steamId[DM_STEAMID_LEN];
	char name[DM_NAME_LEN];
	char text[160];
	bool mine;
	int unread;
}

enum struct DmLine
{
	int at;
	int seq;
	bool mine;
	char text[DM_FULL_LEN];
}

enum struct DmScreen
{
	int request;    // number of the last read: an older answer is dropped
	bool loading;   // the loading panel takes the place of ours
	bool quiet;     // that read refreshes the conversation on screen
	bool sending;   // our next panel takes the place of the one before
	int page;       // of the list, from 0
	bool next;
	int unread;
	int before;     // the conversation starts below this message, 0 = the newest
	int older;      // the page after it starts here, 0 = none
	bool reading;   // one whole message is on screen
	int line;       // which one
	int textPage;
	int textPages;
	char stop[128]; // why the player cannot write here, "" when they can
}

DmScreen g_DmScreen[MAXPLAYERS + 1];
static ArrayList s_DmRows[MAXPLAYERS + 1];    // of DmRow: the page of the list
static ArrayList s_DmCursors[MAXPLAYERS + 1]; // where each page seen so far starts
ArrayList g_DmLines[MAXPLAYERS + 1];          // of DmLine, newest first

void DmMenu_OnDisconnect(int client)
{
	delete s_DmRows[client];
	delete s_DmCursors[client];
	delete g_DmLines[client];
	DmScreen fresh;
	fresh.request = g_DmScreen[client].request;
	g_DmScreen[client] = fresh;
}

/** The number of a new read together with the userid, for its callback. */
int DmMenu_Ask(int client)
{
	g_DmScreen[client].request = (g_DmScreen[client].request + 1) & 0x7FFF;
	g_DmScreen[client].loading = false;
	return GetClientUserId(client) | (g_DmScreen[client].request << 16);
}

/** The player who asked, 0 when they left or asked for something else since. */
int DmMenu_Asker(int asked)
{
	int client = GetClientOfUserId(asked & 0xFFFF);
	return Chat_IsHuman(client) && (asked >>> 16) == g_DmScreen[client].request ? client : 0;
}

/** Sends one of our panels and deletes it. */
void DmMenu_Send(int client, Panel panel, MenuHandler handler)
{
	Titan_ResetLoading(client);
	g_DmScreen[client].sending = true;
	panel.Send(client, handler, MENU_TIME_FOREVER);
	g_DmScreen[client].sending = false;
	delete panel;
}

/* ------------------------------ chat lines --------------------------------- */

/** The next chat line comes to DmMenu_OnLine. False when another plugin waits for it. */
bool DmMenu_Listen(int client, DmMode mode)
{
	if (Capture_IsActive(client) && !Capture_IsOurs(client))
	{
		return false;
	}
	Capture_Clear(client);
	g_Dm[client].mode = mode;
	g_Dm[client].stopped = 0.0;
	Capture_Start(client, null, DmMenu_OnLine, 0, DM_WRITE_SECONDS);
	return true;
}

void DmMenu_StopListening(int client)
{
	g_Dm[client].mode = DmMode_None;
	if (Capture_IsOurs(client))
	{
		Capture_Clear(client);
	}
}

/**
 * The conversation closes and chat lines are public again. `chosen`: the player
 * closed it. When it closed by itself, the next line is held back once (Dm_HoldLine).
 */
void DmMenu_Leave(int client, bool chosen)
{
	bool wrote = g_Dm[client].mode == DmMode_Write;
	DmMenu_StopListening(client);
	g_Dm[client].open = false;
	g_DmScreen[client].reading = false;
	if (wrote)
	{
		g_Dm[client].stopped = chosen ? 0.0 : GetEngineTime();
		Chat_Reply(client, "You left the conversation with %s. Your lines go to the chat again.", g_Dm[client].partnerName);
	}
}

public void DmMenu_OnLine(int client, const char[] text, any data)
{
	DmMode mode = g_Dm[client].mode;
	g_Dm[client].mode = DmMode_None;
	if (mode == DmMode_None || !Chat_IsHuman(client))
	{
		return;
	}
	if (text[0] == '\0')
	{
		if (mode == DmMode_Write)
		{
			g_Dm[client].stopped = GetEngineTime();
			Titan_PrintPlain(client, "You wrote nothing to %s for a while. Your lines go to the chat again.", g_Dm[client].partnerName);
			if (g_Dm[client].open && !g_DmScreen[client].loading && !g_DmScreen[client].reading)
			{
				DmMenu_Panel(client);
			}
		}
		return;
	}
	if (IsChatTrigger())
	{
		// A command: it runs, and may open a menu of its own.
		g_Dm[client].mode = mode;
		DmMenu_Leave(client, false);
		CancelClientMenu(client);
		return;
	}
	char line[DM_TEXT_LEN];
	strcopy(line, sizeof(line), text);
	Titan_Utf8Clean(line);
	TrimString(line);
	if (mode == DmMode_Search)
	{
		Dm_Find(client, line, "");
		return;
	}
	DmMenu_Listen(client, DmMode_Write);
	if (line[0] != '\0')
	{
		Dm_Send(client, g_Dm[client].partner, g_Dm[client].partnerName, line);
	}
}

/* ------------------------------ the list ----------------------------------- */

void DmMenu_List(int client)
{
	DmMenu_Leave(client, true);
	delete s_DmCursors[client];
	DmMenu_LoadList(client, 0);
}

/** Back from a conversation: the page of the list it was picked from. */
void DmMenu_ListBack(int client)
{
	DmMenu_Leave(client, true);
	DmMenu_LoadList(client, g_DmScreen[client].page);
}

static void DmMenu_LoadList(int client, int page)
{
	char steamId[DM_STEAMID_LEN], path[64], cursor[DM_LIST_CURSOR_LEN];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Chat_Reply(client, "Private messages do not work right now.");
		return;
	}
	if (s_DmCursors[client] == null)
	{
		s_DmCursors[client] = new ArrayList(ByteCountToCells(DM_LIST_CURSOR_LEN));
		s_DmCursors[client].PushString("");
	}
	if (page < 0 || page >= s_DmCursors[client].Length)
	{
		page = 0;
	}
	g_DmScreen[client].page = page;
	int asked = DmMenu_Ask(client);
	Titan_ShowLoading(client, "Loading your messages");
	Titan_LoadingRetry(client, DmMenu_ListRetry);
	StringMap query = new StringMap();
	query.SetString("limit", "5");
	s_DmCursors[client].GetString(page, cursor, sizeof(cursor));
	if (cursor[0] != '\0')
	{
		query.SetString("cursor", cursor);
	}
	FormatEx(path, sizeof(path), "/players/%s/messages", steamId);
	TitanAPI_Get(path, query, DmMenu_OnList, asked);
	delete query;
}

static void DmMenu_ListRetry(int client, any data)
{
	DmMenu_LoadList(client, g_DmScreen[client].page);
}

public void DmMenu_OnList(int status, JSON body, const char[] error, any data)
{
	int client = DmMenu_Asker(data);
	if (client == 0 || !Titan_HideLoading(client))
	{
		return;
	}
	if (status != 200 || body == null || s_DmCursors[client] == null)
	{
		Titan_LoadingFailed(client, "Your messages did not load.");
		return;
	}
	JSONObject answer = view_as<JSONObject>(body);
	char cursor[DM_LIST_CURSOR_LEN];
	g_DmScreen[client].unread = answer.GetInt("unread");
	g_DmScreen[client].next = !answer.IsNull("nextCursor") && answer.GetString("nextCursor", cursor, sizeof(cursor));
	s_DmCursors[client].Resize(g_DmScreen[client].page + 1);
	if (g_DmScreen[client].next)
	{
		s_DmCursors[client].PushString(cursor);
	}
	delete s_DmRows[client];
	s_DmRows[client] = new ArrayList(sizeof(DmRow));
	JSONArray items = view_as<JSONArray>(answer.Get("items"));
	DmRow row;
	for (int i = 0; items != null && i < items.Length && i < DM_ROWS; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		item.GetString("steamId", row.steamId, sizeof(DmRow::steamId));
		item.GetString("name", row.name, sizeof(DmRow::name));
		item.GetString("text", row.text, sizeof(DmRow::text));
		row.mine = item.GetBool("mine");
		row.unread = item.GetInt("unread");
		delete item;
		TitanAPI_SanitizeRemoteText(row.name, sizeof(DmRow::name));
		TitanAPI_SanitizeRemoteText(row.text, sizeof(DmRow::text));
		s_DmRows[client].PushArray(row);
	}
	delete items;
	DmMenu_ListPanel(client);
}

static void DmMenu_ListPanel(int client)
{
	char title[96], sub[48], line[256], shown[DM_SHOWN_LEN];
	FormatEx(sub, sizeof(sub), "%d unread", g_DmScreen[client].unread);
	if (g_DmScreen[client].page > 0 || g_DmScreen[client].next)
	{
		Format(sub, sizeof(sub), "%s, page %d", sub, g_DmScreen[client].page + 1);
	}
	TitanMenu_Header(title, sizeof(title), "Private messages", sub);
	Panel panel = new Panel();
	Titan_PanelTitle(panel, title);
	DmRow row;
	int count = s_DmRows[client].Length;
	for (int i = 0; i < count; i++)
	{
		s_DmRows[client].GetArray(i, row);
		FormatEx(line, sizeof(line), "%s: %s%s", row.name, row.mine ? "You: " : "", row.text);
		if (row.unread > 0)
		{
			Format(line, sizeof(line), "(%d) %s", row.unread, line);
		}
		TitanMenu_Fit(shown, sizeof(shown), line);
		panel.CurrentKey = i + 1;
		panel.DrawItem(shown);
	}
	if (count == 0)
	{
		panel.DrawText("You have no private messages yet.");
	}
	panel.CurrentKey = DM_KEY_PLAYERS;
	panel.DrawItem("Players on this server");
	panel.CurrentKey = DM_KEY_FIND;
	panel.DrawItem("Find a player by name");
	TitanMenu_PageEnd(panel, g_DmScreen[client].page > 0, g_DmScreen[client].next);
	DmMenu_Send(client, panel, DmMenu_ListHandler);
}

public int DmMenu_ListHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Chat_IsHuman(client) || s_DmRows[client] == null)
	{
		return 0;
	}
	if (key >= 1 && key <= s_DmRows[client].Length)
	{
		DmRow row;
		s_DmRows[client].GetArray(key - 1, row);
		DmMenu_Open(client, row.steamId, row.name);
	}
	else if (key == DM_KEY_PLAYERS)
	{
		DmMenu_Players(client);
	}
	else if (key == DM_KEY_FIND)
	{
		DmMenu_Search(client);
	}
	else if (key == TITAN_MENU_KEY_NEXT)
	{
		DmMenu_LoadList(client, g_DmScreen[client].page + 1);
	}
	else if (key == TITAN_MENU_KEY_BACK)
	{
		DmMenu_LoadList(client, g_DmScreen[client].page - 1);
	}
	return 0;
}
