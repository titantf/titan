// titan-chat: cross-server chat (legacy titan/chat/global.sp; rows 100, 232, 254,
// 256). Public lines are relayed by themselves (say.sp); `!gc <text>` emits one at
// once and prints it here. Lines from elsewhere (relayed lines, website
// lines posted into this server's channel) arrive through ONE open listen call:
// GET /chat/messages stays open at the API, which answers it the moment a line
// for this server is saved; the answer is printed and the next call starts in
// the same frame. Nothing here runs on a polling timer. Players with
// `globalChat` off see neither, only their own `!gc` lines. A line looks exactly like local chat (Say_FormatStyled)
// after a grey "(server)" tag (titantf/titan#813). "is changing to" and "is now on" of
// another server's map change are lines without a sender, sent like these (#1513), and
// so are the joins, leaves and hops of the other servers (titantf/titan#1569). A line
// that mentions players lists them; the ones here are told so (titantf/titan#1568).

// Longest cursor the API returns is 49 characters (`CHAT_RELAY_CURSOR_MAX`).
#define GLOBAL_CURSOR_LEN 64
// Seconds one listen call may stay open (the API allows 20 at most).
#define GLOBAL_LISTEN_WAIT 20
// A listen call without an answer after this many seconds is lost (it times out
// after 30): an answer titan-api could not read never comes back.
#define GLOBAL_LISTEN_LOST 120.0
// Ids of the lines printed last. The API delivers every line at least once
// (twice at most, after it restarted), so a known id is skipped.
#define GLOBAL_SEEN_MAX 64
#define GLOBAL_ID_LEN 25

static char g_sCursor[GLOBAL_CURSOR_LEN];
static char g_sSeen[GLOBAL_SEEN_MAX][GLOBAL_ID_LEN];
static int g_iSeenNext;
static int g_iListenFailures;
static int g_iListenCall;
static float g_fListenAt;
bool g_bListening;

void Global_Init()
{
	RegConsoleCmd("sm_gc", Command_SendGlobalChat, "Send a message to every Titan server: sm_gc <text>");
	RegConsoleCmd("sm_irc", Command_SendGlobalChat, "Send a message to every Titan server: sm_gc <text>");
	RegConsoleCmd("sm_global", Command_SendGlobalChat, "Send a message to every Titan server: sm_gc <text>");
	RegConsoleCmd("sm_world", Command_SendGlobalChat, "Send a message to every Titan server: sm_gc <text>");
}

static void Global_ServerLabel(char[] out, int maxlen)
{
	FindConVar("hostname").GetString(out, maxlen);
	ReplaceString(out, maxlen, "titan.tf ", "", false);
	ReplaceString(out, maxlen, "|", "-");
	Chat_StripColorBytes(out);
}

/** Bytes the other servers print in front of a line of this one: Global_Deliver's grey "(server) ". */
int Global_LabelBytes()
{
	char server[128];
	Global_ServerLabel(server, sizeof(server));
	return strlen(server) + strlen("\x01" ... C_GREY ... "() \x01");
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
		Chat_Reply(client, "Type your message after the command, for example !gc hello.");
		return Plugin_Handled;
	}
	Cache_RefreshAllSettings();
	// The line as this server's chat draws it; every server prints it after the grey server tag.
	char styled[CHAT_MAX_FORMATTED];
	Say_FormatStyled(client, message, false, false, false, styled, sizeof(styled), Global_LabelBytes());
	Say_Log(client, message, true, false, styled);
	if (!g_bApi || !TitanAPI_IsOnline())
	{
		Chat_Reply(client, "titan.tf cannot be reached, so the other servers may not see your message.");
	}

	Mentions_Finish(client);
	if (Mentions_Has(message))
	{
		char server[128], drawn[CHAT_MAX_FORMATTED];
		Global_ServerLabel(server, sizeof(server));
		Say_FormatStyled(client, message, false, false, true, drawn, sizeof(drawn), Global_LabelBytes());
		if (Mentions_Ask(client, message, styled, drawn, -1, server))
		{
			return Plugin_Handled;
		}
		strcopy(styled, sizeof(styled), drawn);
	}
	Global_DeliverOwn(client, styled);
	return Plugin_Handled;
}

/** Print a !gc line of `client` on this server; the others get it from the API. */
void Global_DeliverOwn(int client, const char[] styled)
{
	char server[128];
	Global_ServerLabel(server, sizeof(server));
	Global_Deliver(client, server, styled);
}

/** Open the listen call unless one is open. A lost one is given up. */
void Global_Listen()
{
	if (!g_bApi)
	{
		return;
	}
	if (g_bListening)
	{
		if (GetEngineTime() - g_fListenAt < GLOBAL_LISTEN_LOST)
		{
			return;
		}
		// The same cursor would bring the same answer: go on from "now".
		g_sCursor[0] = '\0';
	}
	g_bListening = true;
	g_fListenAt = GetEngineTime();
	g_iListenCall++;
	StringMap query = new StringMap();
	if (g_sCursor[0] != '\0')
	{
		query.SetString("after", g_sCursor);
	}
	// The first call only fetches the cursor of "now" and returns at once.
	TitanAPI_Get("/chat/messages", query, OnGlobalListen, g_iListenCall, 0, g_sCursor[0] != '\0' ? GLOBAL_LISTEN_WAIT : 0);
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
	if (data != g_iListenCall)
	{
		// Given up before it came.
		return;
	}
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

/**
 * Print a cross-server line to the players who read the global chat: a grey
 * "(server) " tag, then the line exactly as the sender's own server draws it
 * (Say_FormatStyled: *DEAD* or *SPEC*, prefix, name paint, title, divider, chat paint). The same
 * filters as local chat: players with `globalChat` off and players with
 * `hideChat` on do not receive the lines of others. `author` is the sender
 * when they are on this server, else 0: they always see what they sent.
 */
static void Global_Deliver(int author, const char[] server, const char[] styled)
{
	char line[CHAT_MAX_FORMATTED + 80];
	Format(line, sizeof(line), "\x01%s(%s) \x01%s", C_GREY, server, styled);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Chat_IsHuman(i) || (i != author && (!g_Cache[i].globalChat || g_Cache[i].hideChat)))
		{
			continue;
		}
		Chat_SendRaw(i, author, line);
	}
	char plain[CHAT_MAX_FORMATTED];
	Chat_PlainStyled(styled, plain, sizeof(plain));
	PrintToServer("[global] (%s) %s", server, plain);
}

/**
 * One line from elsewhere. A game line carries `styled`, drawn by the sender's
 * server; a website line (or one from a server without it) gets the plain
 * local look, white name and " : ". Every remote field is sanitised: `styled`
 * keeps only colour codes (Chat_CleanStyled), the rest only text.
 */
static void Global_Print(JSONObject line)
{
	char id[GLOBAL_ID_LEN], name[MAX_NAME_LENGTH], server[64], message[CHAT_MAX_FORMATTED], styled[CHAT_MAX_FORMATTED];
	line.GetString("id", id, sizeof(id));
	if (Global_Seen(id))
	{
		return;
	}
	line.GetString("name", name, sizeof(name));
	line.GetString("serverName", server, sizeof(server));
	line.GetString("message", message, sizeof(message));
	if (line.GetBool("web"))
	{
		strcopy(server, sizeof(server), "Web");
	}
	if (!line.GetString("styled", styled, sizeof(styled)))
	{
		styled[0] = '\0';
	}
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	TitanAPI_SanitizeRemoteText(server, sizeof(server));
	TitanAPI_SanitizeRemoteText(message, sizeof(message));
	Chat_CleanStyled(styled);
	if (message[0] == '\0')
	{
		return;
	}
	if (styled[0] == '\0')
	{
		Format(styled, sizeof(styled), "%s%s : %s", C_WHITE, name, message);
	}
	Cache_RefreshAllSettings();
	Global_Deliver(0, server, styled);
	Global_TellMentioned(line, name, server, styled);
}

/**
 * "X has mentioned you. (server)" for the players here whom a line from
 * elsewhere mentions. The API decides who they are (`mentions`: SteamID64s);
 * names in the text are never matched here. Only players who got the line.
 * `styled` already has their names, drawn by the API (mentions.sp).
 */
static void Global_TellMentioned(JSONObject line, const char[] name, const char[] server, const char[] styled)
{
	if (!line.HasKey("mentions"))
	{
		return;
	}
	JSONArray mentions = view_as<JSONArray>(line.Get("mentions"));
	if (mentions == null)
	{
		return;
	}
	if (mentions.Length > 0)
	{
		Mentions_Log(server, styled);
	}
	for (int i = 0; i < mentions.Length; i++)
	{
		char steamId[32];
		if (!mentions.GetString(i, steamId, sizeof(steamId)))
		{
			continue;
		}
		int target = TitanAPI_FindClientBySteamId64(steamId);
		if (Chat_IsHuman(target) && g_Cache[target].globalChat && !g_Cache[target].hideChat)
		{
			// The API lists nobody who blocked the author.
			if (Mentions_Tell(target, name, server))
			{
				Mentions_Sound(target);
			}
		}
	}
	delete mentions;
}
