// titan-chat: private messages (#1967), showing new ones to the player they are for and
// to nobody else. One listen call per server, like the global chat (global.sp): GET
// /private-messages stays open at the API, which answers it the moment a message for a
// player on this server is stored, on the website or in any game. The API leaves out
// players who turned "Show private messages in game" off. A line shown here stays
// unread on titan.tf until the player opens the conversation or answers.

#define DM_CURSOR_LEN 64
/** Seconds one listen call may stay open (the API allows 20 at most). */
#define DM_LISTEN_WAIT 20
/** Ids shown last: the API can give a message twice. */
#define DM_SHOWN_MAX 128
#define DM_ID_LEN 25
/** Bytes of a message in chat (GAME_MESSAGE_LINE_BYTES is 600), its NUL included. */
#define DM_CHAT_LEN 640
/** Seconds after joining before the unread line, when the join messages are over. */
#define DM_UNREAD_DELAY 10.0

static char s_sDmCursor[DM_CURSOR_LEN];
static char s_sDmShown[DM_SHOWN_MAX][DM_ID_LEN];
static int s_iDmShownNext;
static int s_iDmFailures;
static StringMap s_DmMissed; // SteamID64 of who got a message while the map loaded
bool g_bDmListening;

/** Open the listen call unless one is open. */
void Dm_Listen()
{
	if (!g_bApi || g_bDmListening)
	{
		return;
	}
	g_bDmListening = true;
	StringMap query = new StringMap();
	if (s_sDmCursor[0] != '\0')
	{
		query.SetString("after", s_sDmCursor);
	}
	// The first call only fetches the cursor of "now" and returns at once.
	TitanAPI_Get("/private-messages", query, Dm_OnListen, 0, 0, s_sDmCursor[0] != '\0' ? DM_LISTEN_WAIT : 0);
	delete query;
}

// No TIMER_FLAG_NO_MAPCHANGE: a map change must not leave the listen call closed.
public Action Timer_DmListen(Handle timer)
{
	Dm_Listen();
	return Plugin_Stop;
}

public void Frame_DmListen(any unused)
{
	Dm_Listen();
}

public void Dm_OnListen(int status, JSON body, const char[] error, any data)
{
	g_bDmListening = false;
	if (status != 200 || body == null)
	{
		if (status == 400)
		{
			// The API no longer accepts this cursor: start again from "now".
			s_sDmCursor[0] = '\0';
		}
		// Back off 2 s, 4 s … 32 s while the API is unreachable.
		s_iDmFailures = s_iDmFailures < 5 ? s_iDmFailures + 1 : 5;
		CreateTimer(float(1 << s_iDmFailures), Timer_DmListen);
		return;
	}
	s_iDmFailures = 0;
	JSONObject answer = view_as<JSONObject>(body);
	char cursor[DM_CURSOR_LEN];
	if (answer.GetString("cursor", cursor, sizeof(cursor)) && cursor[0] != '\0')
	{
		strcopy(s_sDmCursor, sizeof(s_sDmCursor), cursor);
	}
	JSONArray items = view_as<JSONArray>(answer.Get("items"));
	for (int i = 0; items != null && i < items.Length; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		Dm_Show(item);
		delete item;
	}
	delete items;
	RequestFrame(Frame_DmListen);
}

/** True when `id` was shown before; otherwise remembers it. */
static bool Dm_WasShown(const char[] id)
{
	for (int i = 0; i < DM_SHOWN_MAX; i++)
	{
		if (StrEqual(s_sDmShown[i], id))
		{
			return true;
		}
	}
	strcopy(s_sDmShown[s_iDmShownNext], DM_ID_LEN, id);
	s_iDmShownNext = (s_iDmShownNext + 1) % DM_SHOWN_MAX;
	return false;
}

/** One new message, in the chat of its receiver only: a long one over a few lines. */
static void Dm_Show(JSONObject item)
{
	char id[DM_ID_LEN], to[DM_STEAMID_LEN], from[DM_STEAMID_LEN], name[DM_NAME_LEN], text[DM_CHAT_LEN];
	item.GetString("to", to, sizeof(to));
	int client = TitanAPI_FindClientBySteamId64(to);
	if (!Chat_IsHuman(client))
	{
		// Still loading: the unread line tells them once they are in.
		if (s_DmMissed == null)
		{
			s_DmMissed = new StringMap();
		}
		s_DmMissed.SetValue(to, true);
		return;
	}
	if (!item.GetString("id", id, sizeof(id)) || Dm_WasShown(id))
	{
		return;
	}
	item.GetString("steamId", from, sizeof(from));
	item.GetString("name", name, sizeof(name));
	item.GetString("text", text, sizeof(text));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	TitanAPI_SanitizeRemoteText(text, sizeof(text));

	Dm_Own(client);
	strcopy(g_Dm[client].writer, sizeof(DmState::writer), from);
	strcopy(g_Dm[client].writerName, sizeof(DmState::writerName), name);
	Dm_SetSeen(client, from, item.GetInt("seq"));

	char line[DM_CHAT_LEN + DM_NAME_LEN + 96];
	FormatEx(line, sizeof(line), "\x01%sPrivate from %s:%s %s %s(%s)", C_DM, name, C_WHITE, text, C_GREY,
		item.GetBool("more") ? "!dm for the rest, !r to answer" : "!r to answer");
	Chat_SendRaw(client, 0, line);
	DmMenu_OnNew(client, from);
}

/* ------------------------------ on joining --------------------------------- */

void Dm_OnPlayerLoaded(int client)
{
	if (IsFakeClient(client))
	{
		return;
	}
	Dm_Own(client);
	char steamId[DM_STEAMID_LEN];
	bool missed = s_DmMissed != null && TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)) && s_DmMissed.Remove(steamId);
	if (missed || !g_Dm[client].told)
	{
		g_Dm[client].told = true;
		CreateTimer(DM_UNREAD_DELAY, Timer_DmUnread, GetClientUserId(client));
	}
}

public Action Timer_DmUnread(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	char steamId[DM_STEAMID_LEN], path[64];
	if (Chat_IsHuman(client) && g_bApi && TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		StringMap query = new StringMap();
		query.SetString("limit", "1");
		FormatEx(path, sizeof(path), "/players/%s/messages", steamId);
		TitanAPI_Get(path, query, Dm_OnUnread, userid);
		delete query;
	}
	return Plugin_Stop;
}

/** One line with the number; the messages stay in the menu. */
public void Dm_OnUnread(int status, JSON body, const char[] error, any userid)
{
	int client = GetClientOfUserId(userid);
	if (status != 200 || body == null || !Chat_IsHuman(client))
	{
		return;
	}
	JSONObject answer = view_as<JSONObject>(body);
	int unread = answer.GetInt("unread");
	if (unread > 0 && answer.GetBool("inGame"))
	{
		Titan_PrintPlain(client, "You have %d unread private message%s. Type %s!dm%s to read.", unread, unread == 1 ? "" : "s", C_BLUE, C_WHITE);
	}
}
