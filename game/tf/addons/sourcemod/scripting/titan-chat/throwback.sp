// titan-chat: `!throwback` (#124) prints one random old line of the global chat
// to everyone on the server, with who wrote it and when:
//
//   Throwback: "<text>" - <name>, 3 Feb 2026
//
// The API picks the line (`GET /chat/throwback`): public lines only, never a
// deleted one and never one of a private, banned or gagged player. One line per
// THROWBACK_COOLDOWN seconds for the whole server, so it cannot fill the chat.

#define THROWBACK_COOLDOWN 120

static int s_iThrowbackLast;       // GetTime() of the last printed line
static bool s_bThrowbackPending;   // a request is in flight

void Throwback_Init()
{
	RegConsoleCmd("sm_throwback", Command_Throwback, "Show everyone a random old message from the global chat");
}

/** Seconds until the next line may be printed (0 = now). */
static int Throwback_Wait()
{
	int wait = s_iThrowbackLast + THROWBACK_COOLDOWN - GetTime();
	return s_iThrowbackLast > 0 && wait > 0 ? wait : 0;
}

public Action Command_Throwback(int client, int args)
{
	if (!Chat_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (Chat_IsGagged(client))
	{
		Chat_Reply(client, "You cannot show an old message as you are gagged.");
		return Plugin_Handled;
	}
	if (!g_bApi)
	{
		Chat_Reply(client, "Old messages are temporarily unavailable. Please try again later.");
		return Plugin_Handled;
	}
	int wait = Throwback_Wait();
	if (wait > 0)
	{
		Chat_Reply(client, "The next old message can be shown in %d %s.", wait, wait == 1 ? "second" : "seconds");
		return Plugin_Handled;
	}
	if (s_bThrowbackPending)
	{
		Chat_Reply(client, "An old message is already on its way.");
		return Plugin_Handled;
	}
	s_bThrowbackPending = true;
	TitanAPI_Get("/chat/throwback", null, Throwback_OnLoaded, GetClientUserId(client));
	return Plugin_Handled;
}

public void Throwback_OnLoaded(int httpStatus, JSON body, const char[] error, any userId)
{
	s_bThrowbackPending = false;
	int client = GetClientOfUserId(userId);
	// Left or gagged while the answer was on its way: nothing is shown.
	if (client == 0 || !IsClientInGame(client) || Chat_IsGagged(client))
	{
		return;
	}
	if (httpStatus != 200 || body == null)
	{
		Chat_Reply(client, "Old messages are temporarily unavailable. Please try again later.");
		return;
	}
	JSONObject root = view_as<JSONObject>(body);
	if (!root.HasKey("line") || root.IsNull("line"))
	{
		Chat_Reply(client, "There is no old message to show right now.");
		return;
	}
	char text[128], name[72], date[16];
	JSONObject found = view_as<JSONObject>(root.Get("line"));
	found.GetString("text", text, sizeof(text));
	found.GetString("name", name, sizeof(name));
	found.GetString("date", date, sizeof(date));
	delete found;
	TitanAPI_SanitizeRemoteText(text, sizeof(text));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	TitanAPI_SanitizeRemoteText(date, sizeof(date));
	if (text[0] == '\0' || name[0] == '\0')
	{
		return;
	}
	s_iThrowbackLast = GetTime();
	char line[512];
	FormatEx(line, sizeof(line), "%sThrowback: \"%s\" %s- %s, %s", TITAN_PLAIN, text, C_GREY, name, date);
	Titan_PrintLine(0, "", line);
}
