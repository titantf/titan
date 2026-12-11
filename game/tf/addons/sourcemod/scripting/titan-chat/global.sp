// titan-chat: cross-server "IRC" chat (legacy titan/chat/global.sp; rows 100, 232,
// 254, 256). `!gc <text>` emits an immediate global `chat.message` and prints it
// locally. Lines from elsewhere (global lines of the other servers, website
// lines posted into this server's channel) arrive through ONE open listen call:
// GET /chat/messages stays open at the API, which answers it the moment a line
// for this server is saved; the answer is printed and the next call starts in
// the same frame. Nothing here runs on a polling timer. Players with
// `globalChat` off see neither.

// Longest cursor the API returns is 49 characters (`CHAT_RELAY_CURSOR_MAX`).
#define GLOBAL_CURSOR_LEN 64
// Seconds one listen call may stay open (the API allows 20 at most).
#define GLOBAL_LISTEN_WAIT 20
// Ids of the lines printed last. The API delivers every line at least once
// (twice at most, after it restarted), so a known id is skipped.
#define GLOBAL_SEEN_MAX 64
#define GLOBAL_ID_LEN 25

static char g_sCursor[GLOBAL_CURSOR_LEN];
static char g_sSeen[GLOBAL_SEEN_MAX][GLOBAL_ID_LEN];
static int g_iSeenNext;
static int g_iListenFailures;
bool g_bListening;

void Global_Init()
{
	RegConsoleCmd("sm_gc", Command_SendGlobalChat, "Send a message to every Titan server");
	RegConsoleCmd("sm_irc", Command_SendGlobalChat, "Send a message to every Titan server");
	RegConsoleCmd("sm_global", Command_SendGlobalChat, "Send a message to every Titan server");
	RegConsoleCmd("sm_world", Command_SendGlobalChat, "Send a message to every Titan server");
}

static void Global_ServerLabel(char[] out, int maxlen)
{
	FindConVar("hostname").GetString(out, maxlen);
	ReplaceString(out, maxlen, "titan.tf ", "", false);
	ReplaceString(out, maxlen, "|", "-");
	Chat_StripColorBytes(out);
}

public Action Command_SendGlobalChat(int client, int args)
{
	if (!Chat_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (Chat_IsGagged(client))
	{
		Chat_Reply(client, "You cannot send a message to the global chat as you are gagged.");
		return Plugin_Handled;
	}
	char message[CHAT_MAX_MESSAGE];
	GetCmdArgString(message, sizeof(message));
	StripQuotes(message);
	TrimString(message);
	Chat_StripColorBytes(message);
	if (message[0] == '\0')
	{
		Chat_Reply(client, "No message was supplied.");
		return Plugin_Handled;
	}
	Say_Log(client, message, true, false);
	Cache_RefreshAllSettings();

	char server[128];
	Global_ServerLabel(server, sizeof(server));
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Chat_IsHuman(i) && g_Cache[i].globalChat)
		{
			PrintToChat(i, "\x01%sIRC | %s - %s%N %s: %s", C_GREY, server, C_BLUE, client, C_WHITE, message);
		}
	}
	return Plugin_Handled;
}

/** Open the listen call unless one is open. */
void Global_Listen()
{
	if (!g_bApi || g_bListening)
	{
		return;
	}
	g_bListening = true;
	StringMap query = new StringMap();
	if (g_sCursor[0] != '\0')
	{
		query.SetString("after", g_sCursor);
	}
	// The first call only fetches the cursor of "now" and returns at once.
	TitanAPI_Get("/chat/messages", query, OnGlobalListen, 0, 0, g_sCursor[0] != '\0' ? GLOBAL_LISTEN_WAIT : 0);
	delete query;
}

// No TIMER_FLAG_NO_MAPCHANGE: a map change during the back-off must not leave
// the relay closed until something else reopens it.
public Action Timer_GlobalListen(Handle timer)
{
	Global_Listen();
	return Plugin_Stop;
}

public void OnGlobalListen(int status, JSON body, const char[] error, any data)
{
	g_bListening = false;
	if (status != 200 || body == null)
	{
		if (status == 400)
		{
			// The API no longer accepts this cursor: start again from "now".
			g_sCursor[0] = '\0';
		}
		// Back off 2 s, 4 s … 32 s while the API is unreachable.
		g_iListenFailures = g_iListenFailures < 5 ? g_iListenFailures + 1 : 5;
		CreateTimer(float(1 << g_iListenFailures), Timer_GlobalListen);
		return;
	}
	g_iListenFailures = 0;
	JSONObject obj = view_as<JSONObject>(body);
	char cursor[GLOBAL_CURSOR_LEN];
	if (obj.GetString("nextCursor", cursor, sizeof(cursor)) && cursor[0] != '\0')
	{
		strcopy(g_sCursor, sizeof(g_sCursor), cursor);
	}
	JSONArray items = view_as<JSONArray>(obj.Get("items"));
	if (items != null)
	{
		for (int i = 0; i < items.Length; i++)
		{
			JSONObject line = view_as<JSONObject>(items.Get(i));
			Global_Print(line);
			delete line;
		}
		delete items;
	}
	RequestFrame(Frame_GlobalListen);
}

public void Frame_GlobalListen(any unused)
{
	Global_Listen();
}

/** True when `id` was printed before; otherwise remembers it. */
static bool Global_Seen(const char[] id)
{
	if (id[0] == '\0')
	{
		return false;
	}
	for (int i = 0; i < GLOBAL_SEEN_MAX; i++)
	{
		if (StrEqual(g_sSeen[i], id))
		{
			return true;
		}
	}
	strcopy(g_sSeen[g_iSeenNext], GLOBAL_ID_LEN, id);
	g_iSeenNext = (g_iSeenNext + 1) % GLOBAL_SEEN_MAX;
	return false;
}

/** "IRC | Server - Name : text" ("(Web) " first for a website line). Every remote field is sanitised and printed as %s. */
static void Global_Print(JSONObject line)
{
	char id[GLOBAL_ID_LEN], name[MAX_NAME_LENGTH], server[64], message[CHAT_MAX_FORMATTED];
	line.GetString("id", id, sizeof(id));
	if (Global_Seen(id))
	{
		return;
	}
	line.GetString("name", name, sizeof(name));
	line.GetString("serverName", server, sizeof(server));
	line.GetString("message", message, sizeof(message));
	bool web = line.GetBool("web");
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	TitanAPI_SanitizeRemoteText(server, sizeof(server));
	TitanAPI_SanitizeRemoteText(message, sizeof(message));
	if (message[0] == '\0')
	{
		return;
	}
	// A website line of this server's own channel already has "Web" as its server label.
	bool tagged = web && !StrEqual(server, "Web");
	Cache_RefreshAllSettings();
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Chat_IsHuman(i) && g_Cache[i].globalChat)
		{
			PrintToChat(i, "\x01%sIRC | %s%s - %s%s %s: %s", C_GREY, tagged ? "(Web) " : "", server, C_BLUE, name, C_WHITE, message);
		}
	}
}
