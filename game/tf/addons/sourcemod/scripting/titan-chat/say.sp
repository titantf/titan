// titan-chat: the say / say_team hook (sole owner, legacy core.sp:181-182,
// titan/chat/function.sp, titan/chat/log.sp, titan/chat/quote.sp).
//
// For every human chat line:
//  0. a private message ("!dm", "!r", also one with a slip in it) is taken out before
//     anything else sees it (#1967, dm.sp): it is never shown, logged or sent on;
//  1. an active TitanChat_CaptureInput or an open private conversation gets the line
//     instead of the chat;
//  2. gagged players are silenced; a line that looks meant for one player is held back once;
//  3. chat triggers typed with smart quotes ('like this') are re-sent with
//     straight double quotes so their arguments parse (legacy quote.sp);
//  4. command triggers ("!cmd", "/cmd") run through SourceMod; a "!cmd" line
//     is shown with the styled name (step 6 without the log and anti-spam). A word that is no
//     command may open "Did you mean" (didyoumean.sp);
//  5. the anti-spam drops a line repeated quickly (each copy within
//     titan_chat_spam_window s of the last): from the titan_chat_spam_warn-th
//     repeat with a warning, a 20 s gag at titan_chat_spam_gag. Words that run a
//     command without "!" (titan_chat_spam_exempt: rtd, rtv, nominate...) never count;
//  6. the line is logged as `chat.message`, a public one for every titan server
//     (Say_IsCrossChat), and broadcast with the rank prefix, dyes, mentions, spoilers,
//     easter eggs and the words staff swap (replace.sp, #177). Players with `hideChat` do not receive other players' lines.

static char g_sLastMessage[MAXPLAYERS + 1][CHAT_MAX_MESSAGE];
static int g_iStrikes[MAXPLAYERS + 1];
static float g_fLastMessageTime[MAXPLAYERS + 1];
static ConVar g_cvSpamWarn;
static ConVar g_cvSpamGag;
static ConVar g_cvSpamWindow;
static ConVar g_cvSpamExempt;

void Say_Init()
{
	AddCommandListener(Listener_Say, "say");
	AddCommandListener(Listener_Say, "say_team");
	g_cvSpamWarn = CreateConVar("titan_chat_spam_warn", "4",
		"Quick repeats of the same chat line after which further repeats are not sent (with a warning)", _, true, 1.0);
	g_cvSpamGag = CreateConVar("titan_chat_spam_gag", "6",
		"Quick repeats of the same chat line that gag the player for 20 s", _, true, 1.0);
	g_cvSpamWindow = CreateConVar("titan_chat_spam_window", "10",
		"Seconds: a copy sent later than this after the previous one starts the count again (0 = no limit)", _, true, 0.0);
	g_cvSpamExempt = CreateConVar("titan_chat_spam_exempt", "rtd,roll,rtv,rockthevote,nominate,timeleft,nextmap,currentmap,thetime,ff,motd",
		"Comma-separated words that run a command when typed without ! (RTD, map vote, info): a line starting with one never counts as spam");
}

void Say_OnDisconnect(int client)
{
	g_sLastMessage[client][0] = '\0';
	g_iStrikes[client] = 0;
	g_fLastMessageTime[client] = 0.0;
	g_fSpamGagUntil[client] = 0.0;
}

/** 'quoted words' → "quoted words" for chat triggers (legacy Client_Say). */
static bool Say_FixQuotes(const char[] original, char[] fixed, int maxlen)
{
	if (strlen(original) < 2 || StrContains(original, "\"") != -1)
	{
		return false;
	}
	strcopy(fixed, maxlen, original);
	ReplaceString(fixed, maxlen, "''", "\"");
	int len = strlen(fixed);
	for (int i = 0; i < len; i++)
	{
		if (fixed[i] == '\'' && (i == 0 || fixed[i - 1] == ' '))
		{
			for (int x = i + 1; x < len; x++)
			{
				if (fixed[x] == '\'' && (fixed[x + 1] == ' ' || fixed[x + 1] == '\0'))
				{
					fixed[x] = '"';
					fixed[i] = '"';
				}
				if (fixed[x] == '"')
				{
					i = x + 1;
					break;
				}
			}
		}
	}
	return !StrEqual(fixed, original);
}

/** The line starts with a word of titan_chat_spam_exempt (RTD's "rtd", "rtv", "nominate <map>"...). */
static bool Say_IsExemptTrigger(const char[] message)
{
	char word[32];
	int len = 0;
	while (message[len] != '\0' && !IsCharSpace(message[len]) && len < sizeof(word) - 1)
	{
		word[len] = message[len];
		len++;
	}
	word[len] = '\0';
	if (len == 0)
	{
		return false;
	}
	char list[256], parts[24][32];
	g_cvSpamExempt.GetString(list, sizeof(list));
	int count = ExplodeString(list, ",", parts, sizeof(parts), sizeof(parts[]));
	for (int i = 0; i < count; i++)
	{
		TrimString(parts[i]);
		if (parts[i][0] != '\0' && StrEqual(word, parts[i], false))
		{
			return true;
		}
	}
	return false;
}

/**
 * The same line sent again quickly (each copy within titan_chat_spam_window s of the last):
 * dropped with a warning from the titan_chat_spam_warn-th repeat, a 20 s gag at
 * titan_chat_spam_gag (legacy LogChat had 3 and 5 with no time limit, so typing
 * "rtd" or "gg" now and then added up to a warning). The gag is titan-chat's own
 * (Chat_IsGagged): one by basecomm has no end.
 */
static bool Say_IsSpam(int client, const char[] message)
{
	if (Say_IsExemptTrigger(message))
	{
		return false;
	}
	float now = GetEngineTime();
	float window = g_cvSpamWindow.FloatValue;
	bool repeat = StrEqual(message, g_sLastMessage[client], false)
		&& (window <= 0.0 || now - g_fLastMessageTime[client] <= window);
	g_fLastMessageTime[client] = now;
	if (!repeat)
	{
		strcopy(g_sLastMessage[client], sizeof(g_sLastMessage[]), message);
		g_iStrikes[client] = 0;
		return false;
	}
	g_iStrikes[client]++;
	int gag = g_cvSpamGag.IntValue;
	if (g_iStrikes[client] >= gag)
	{
		PrintToChat(client, "\x01\x07FF4040Too many messages! Please wait a few seconds..");
		g_fSpamGagUntil[client] = now + CHAT_SPAM_GAG_SECONDS;
		g_iStrikes[client] = 0;
		g_sLastMessage[client][0] = '\0';
		return true;
	}
	if (g_iStrikes[client] >= g_cvSpamWarn.IntValue)
	{
		PrintToChat(client, "\x01\x07FF4040WARNING: Your message was not sent because it is identical to the previous %d messages you sent. Strikes Remaining: %d",
			g_iStrikes[client], gag - g_iStrikes[client]);
		return true;
	}
	return false;
}

/**
 * Auto cross-server chat (titantf/titan#813): this public line is offered to every titan
 * server. Team chat and commands ("!cmd", "/cmd", words like "rtv" that run one) stay here,
 * and so do the lines of a player staff muted. The API has the last word: the
 * `crossServerChat` flag, bans, gags of the other servers and the relay cap.
 */
static bool Say_IsCrossChat(int client, const char[] message, bool teamOnly)
{
	return !teamOnly && message[0] != '!' && message[0] != '/' && !Say_IsExemptTrigger(message)
		&& !(g_bBaseComm && BaseComm_IsClientMuted(client));
}

public Action Listener_Say(int client, const char[] command, int argc)
{
	if (!Chat_IsHuman(client))
	{
		return Plugin_Continue;
	}
	char message[CHAT_MAX_MESSAGE];
	GetCmdArgString(message, sizeof(message));
	StripQuotes(message);
	TrimString(message);

	if (Dm_TakeLine(client, message))
	{
		Dm_SetHidden(client);
		return Plugin_Handled;
	}
	if (Capture_IsActive(client))
	{
		Dm_SetHidden(client);
		Chat_StripColorBytes(message);
		Capture_Deliver(client, message);
		return Plugin_Handled;
	}
	if (Chat_IsGagged(client) || message[0] == '\0')
	{
		// Nobody sees this line, so it plays no say sound either (#4061).
		Dm_SetHidden(client);
		return Plugin_Handled;
	}
	if (Dm_HoldLine(client, message))
	{
		Dm_SetHidden(client);
		return Plugin_Handled;
	}
	if (IsChatTrigger())
	{
		Dym_OnCommand(message);
		char fixed[CHAT_MAX_MESSAGE];
		if (Say_FixQuotes(message, fixed, sizeof(fixed)))
		{
			FakeClientCommand(client, "%s %s", command, fixed);
			return Plugin_Handled;
		}
		if (message[0] == '/')
		{
			return Plugin_Continue;
		}
		// A public trigger ("!fov 110") still runs when the line is blocked, so
		// it is shown like any line, with the styled name (#747).
		Cache_RefreshAllSettings();
		Say_Broadcast(client, message, StrEqual(command, "say_team"), false);
		return Plugin_Handled;
	}
	bool spoiler = g_Cache[client].spoiler
		&& (StrContains(message, "/spoiler") != -1 || StrContains(message, "!spoiler") != -1);
	if (!spoiler && message[0] == '/')
	{
		// Unknown "/word": silent like SourceMod's silent triggers (legacy Plugin_Stop).
		Dym_OnUnknown(client, message);
		return Plugin_Handled;
	}
	if (Say_IsSpam(client, message))
	{
		Dm_SetHidden(client);
		return Plugin_Handled;
	}
	if (message[0] == '!')
	{
		Dym_OnUnknown(client, message);
	}
	bool teamOnly = StrEqual(command, "say_team");
	Cache_RefreshAllSettings();
	bool crossChat = Say_IsCrossChat(client, message, teamOnly);
	char styled[CHAT_MAX_FORMATTED];
	if (crossChat)
	{
		Say_FormatStyled(client, message, false, spoiler, false, styled, sizeof(styled), Global_LabelBytes());
	}
	Say_Log(client, message, false, teamOnly, styled, crossChat);
	Say_Broadcast(client, message, teamOnly, spoiler);
	return Plugin_Handled;
}

/**
 * Ask titan-api to send the waiting chat lines at its next tick, at most once
 * per CHAT_FLUSH_SECONDS: website viewers of this server's channel then read an
 * in-game line about a second after it was typed instead of up to 5 s later,
 * and a busy chat still costs one extra request every CHAT_FLUSH_SECONDS.
 */
static void Say_RequestFlush()
{
	float now = GetEngineTime();
	if (now - g_fLastChatFlush < CHAT_FLUSH_SECONDS)
	{
		if (g_hChatFlush == null)
		{
			g_hChatFlush = CreateTimer(CHAT_FLUSH_SECONDS - (now - g_fLastChatFlush), Timer_ChatFlush);
		}
		return;
	}
	g_fLastChatFlush = now;
	TitanAPI_RequestFlush();
}

public Action Timer_ChatFlush(Handle timer)
{
	g_hChatFlush = null;
	if (g_bApi)
	{
		g_fLastChatFlush = GetEngineTime();
		TitanAPI_RequestFlush();
	}
	return Plugin_Stop;
}

/**
 * Emit `chat.message`: at the next tick for a `!gc` line and a public line offered to
 * every server (`crossChat`), a little later for the others. All keep their normal
 * lifetime, so an API outage does not cost the chat history; the API sends no line to
 * the other servers that waited over a minute. Lines for other
 * servers carry `styled` (Say_FormatStyled), which those print as it is after the grey
 * server tag (titantf/titan#813). `bubble`: a chat bubble's phrase, kept for moderation
 * and shown in no chat (titantf/titan#1776).
 */
void Say_Log(int client, const char[] message, bool global, bool teamOnly, const char[] styled = "", bool crossChat = false, bool bubble = false)
{
	if (!g_bApi)
	{
		return;
	}
	char map[128];
	GetCurrentMap(map, sizeof(map));
	JSONObject payload = new JSONObject();
	payload.SetString("message", message);
	payload.SetBool("global", global);
	payload.SetBool("bubble", bubble);
	payload.SetBool("crossChat", crossChat);
	payload.SetBool("teamOnly", teamOnly);
	payload.SetInt("team", GetClientTeam(client));
	payload.SetString("map", map);
	if (styled[0] != '\0')
	{
		payload.SetString("styled", styled);
	}
	TitanAPI_Emit(client, TITAN_EV_CHAT_MESSAGE, payload, TITAN_EV_CHAT_MESSAGE_FLAGS);
	delete payload;
	if (crossChat || global)
	{
		g_fLastChatFlush = GetEngineTime();
		TitanAPI_RequestFlush();
	}
	else if (!bubble)
	{
		Say_RequestFlush();
	}
}

/** "*DEAD* ", "*SPEC*(TEAM) ": TF2's words, or the equipped tag between the same stars (Titan_ChatState, #1535). */
static void Say_StateTag(int client, bool teamOnly, char[] out, int maxlen)
{
	if (GetClientTeam(client) <= 1)
	{
		Titan_ChatState(false, true, teamOnly, g_Cache[client].specTag, g_Cache[client].specTagColor, out, maxlen);
	}
	else
	{
		Titan_ChatState(!IsPlayerAlive(client), false, teamOnly, g_Cache[client].deadTag, g_Cache[client].deadTagColor, out, maxlen);
	}
}

/** " : " between name and message, or the equipped Prefix Divider. */
void Say_Divider(int client, char[] out, int maxlen)
{
	if (g_Cache[client].divider[0] != '\0')
	{
		Format(out, maxlen, " \x07%s%s\x01 ", g_Cache[client].dividerColor, g_Cache[client].divider);
	}
	else
	{
		strcopy(out, maxlen, " : ");
	}
}

/**
 * A chat line of `client`: the state (*DEAD*, *SPEC*, (TEAM)), rank prefix, styled name
 * (paints, title, tags), divider and the message in its chat paint. The local chat and
 * the cross-server relay (global.sp, titantf/titan#813) both draw a line with
 * this, so a relayed line looks exactly like a local one. `mentions` tells the
 * @mentioned players on this server (local lines only). `before`: bytes another server
 * prints in front of the line (Global_LabelBytes), so rainbow colours leave room for them;
 * such a line has no booster mark, which is about this server only (#6311).
 */
void Say_FormatStyled(int client, const char[] original, bool teamOnly, bool spoiler, bool mentions, char[] out, int maxlen, int before = 0)
{
	char message[CHAT_MAX_FORMATTED];
	strcopy(message, sizeof(message), original);
	Chat_StripColorBytes(message);
	Rainbow_StripMarks(message);
	Replace_Apply(message, sizeof(message), spoiler);
	Lenny_ApplyEasterEggs(message, sizeof(message));
	Faces_Apply(message, sizeof(message));
	if (mentions)
	{
		Mentions_Apply(client, message, sizeof(message), teamOnly);
	}
	Chat_ApplyColorEscapes(message, sizeof(message));
	if (spoiler)
	{
		ReplaceString(message, sizeof(message), "/spoiler", "*Spoiler* \x0800000080", false);
		ReplaceString(message, sizeof(message), "!spoiler", "*Spoiler* \x0800000080", false);
	}
	else if (g_Cache[client].chatDye[0] != '\0')
	{
		Format(message, sizeof(message), "\x07%s%s", g_Cache[client].chatDye, message);
	}
	else
	{
		Format(message, sizeof(message), "%s%s", C_WHITE, message);
	}
	if (!spoiler && g_Cache[client].rainbowMessage)
	{
		// Marks for Rainbow_Paint below. A spoiler keeps its hiding colour.
		Format(message, sizeof(message), "%s%s%s", RAINBOW_OPEN_TEXT, message, RAINBOW_CLOSE_TEXT);
	}

	char state[96], name[CHAT_MAX_FORMATTED], divider[48];
	Say_StateTag(client, teamOnly, state, sizeof(state));
	Format_ChatName(client, name, sizeof(name), true, before == 0);
	Say_Divider(client, divider, sizeof(divider));
	Format(out, maxlen, "\x01%s%s%s%s", state, name, divider, message);
	// The API still draws the mentioned players' names into a line without them.
	Rainbow_Paint(out, maxlen, !mentions && Mentions_Has(original) ? before + CHAT_MENTION_ROOM : before);
}

/**
 * Format and deliver one chat line of `client`.
 * A line that mentions players waits a moment for the API to draw their names (mentions.sp).
 */
void Say_Broadcast(int client, const char[] original, bool teamOnly, bool spoiler)
{
	Mentions_Finish(client);
	int team = teamOnly ? GetClientTeam(client) : -1;
	char line[CHAT_MAX_FORMATTED];
	Say_FormatStyled(client, original, teamOnly, spoiler, true, line, sizeof(line));
	if (Mentions_Has(original))
	{
		char typed[CHAT_MAX_FORMATTED];
		Say_FormatStyled(client, original, teamOnly, spoiler, false, typed, sizeof(typed));
		if (Mentions_Ask(client, original, typed, line, team))
		{
			return;
		}
	}
	Say_Deliver(client, original, team, line);
}

/** Print a formatted line of `client` to the players who read it: those of `team`, or everyone (-1). */
void Say_Deliver(int client, const char[] original, int team, const char[] line)
{
	// Everyone gets the same line: no admin level for staff viewers either (#1308).
	for (int target = 1; target <= MaxClients; target++)
	{
		if (!IsClientInGame(target) || IsFakeClient(target))
		{
			continue;
		}
		if (team != -1 && GetClientTeam(target) != team)
		{
			continue;
		}
		if (target != client && g_Cache[target].hideChat)
		{
			continue;
		}
		Chat_SendRaw(target, client, line);
	}
	PrintToServer("%N: %s", client, original);
}
