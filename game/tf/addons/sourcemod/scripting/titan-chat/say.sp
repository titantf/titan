// titan-chat: the say / say_team hook (sole owner, legacy core.sp:181-182,
// titan/chat/function.sp, titan/chat/log.sp, titan/chat/quote.sp).
//
// For every human chat line:
//  1. an active TitanChat_CaptureInput gets the line instead of the chat;
//  2. gagged players are silenced;
//  3. chat triggers typed with smart quotes ('like this') are re-sent with
//     straight double quotes so their arguments parse (legacy quote.sp);
//  4. command triggers ("!cmd", "/cmd") are left to SourceMod;
//  5. the anti-spam drops repeated lines (warning at 3, 20 s gag at 5 strikes);
//  6. the line is logged as `chat.message` and broadcast with the rank
//     prefix, dyes, mentions, spoilers and easter eggs. Players with the
//     `hideChat` setting do not receive other players' lines.

static char g_sLastMessage[MAXPLAYERS + 1][CHAT_MAX_MESSAGE];
static int g_iStrikes[MAXPLAYERS + 1];

void Say_Init()
{
	AddCommandListener(Listener_Say, "say");
	AddCommandListener(Listener_Say, "say_team");
}

void Say_OnDisconnect(int client)
{
	g_sLastMessage[client][0] = '\0';
	g_iStrikes[client] = 0;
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

/** Identical consecutive lines: warn from the 3rd, gag for 20 s at the 5th (legacy LogChat). */
static bool Say_IsSpam(int client, const char[] message)
{
	if (!StrEqual(message, g_sLastMessage[client], false))
	{
		strcopy(g_sLastMessage[client], sizeof(g_sLastMessage[]), message);
		g_iStrikes[client] = 0;
		return false;
	}
	g_iStrikes[client]++;
	if (g_iStrikes[client] >= ANTISPAM_MAX_STRIKES)
	{
		PrintToChat(client, "\x01\x07FF4040Too many messages! Please wait a few seconds..");
		ServerCommand("sm_gag #%d 20", GetClientUserId(client));
		g_iStrikes[client] = 0;
		g_sLastMessage[client][0] = '\0';
		return true;
	}
	if (g_iStrikes[client] >= ANTISPAM_WARN_STRIKES)
	{
		PrintToChat(client, "\x01\x07FF4040WARNING: Your message was not sent because it is identical to the previous %d messages you sent. Strikes Remaining: %d",
			g_iStrikes[client], ANTISPAM_MAX_STRIKES - g_iStrikes[client]);
		return true;
	}
	return false;
}

/** @mentions: centre text to the mentioned player and their name highlighted (legacy CP_OnChatMessage). */
static void Say_Mentions(int client, char[] message, int maxlen)
{
	int mentions = Titan_CountChar(message, '@');
	int from = 0;
	for (int m = 0; m < mentions; m++)
	{
		int at = StrContains(message[from], "@");
		if (at == -1)
		{
			return;
		}
		at += from;
		char pattern[MAX_NAME_LENGTH];
		int len = 0;
		for (int j = at + 1; message[j] != '\0' && !IsCharSpace(message[j]) && len < sizeof(pattern) - 1; j++)
		{
			pattern[len++] = message[j];
		}
		pattern[len] = '\0';
		from = at + 1;
		int target = Chat_FindTarget(pattern);
		if (target <= 0 || len == 0)
		{
			continue;
		}
		PrintCenterText(target, "%N has mentioned you.", client);
		char needle[MAX_NAME_LENGTH + 1], replacement[CHAT_MAX_NAME];
		Format(needle, sizeof(needle), "@%s", pattern);
		Format_Name(target, replacement, sizeof(replacement));
		if (g_Cache[client].chatDye[0] != '\0')
		{
			Format(replacement, sizeof(replacement), "%s\x07%s", replacement, g_Cache[client].chatDye);
		}
		else
		{
			Format(replacement, sizeof(replacement), "%s%s", replacement, C_WHITE);
		}
		ReplaceStringEx(message, maxlen, needle, replacement, -1, -1, false);
		from = at + strlen(replacement);
		if (from >= strlen(message))
		{
			return;
		}
	}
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

	if (Capture_IsActive(client))
	{
		Chat_StripColorBytes(message);
		Capture_Deliver(client, message);
		return Plugin_Handled;
	}
	if (Chat_IsGagged(client) || message[0] == '\0')
	{
		return Plugin_Handled;
	}
	if (IsChatTrigger())
	{
		char fixed[CHAT_MAX_MESSAGE];
		if (Say_FixQuotes(message, fixed, sizeof(fixed)))
		{
			FakeClientCommand(client, "%s %s", command, fixed);
			return Plugin_Handled;
		}
		return Plugin_Continue;
	}
	bool spoiler = g_Cache[client].spoiler
		&& (StrContains(message, "/spoiler") != -1 || StrContains(message, "!spoiler") != -1);
	if (!spoiler && message[0] == '/')
	{
		// Unknown "/word": silent like SourceMod's silent triggers (legacy Plugin_Stop).
		return Plugin_Handled;
	}
	if (Say_IsSpam(client, message))
	{
		return Plugin_Handled;
	}
	bool teamOnly = StrEqual(command, "say_team");
	Cache_RefreshAllSettings();
	Say_Log(client, message, false, teamOnly);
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

/** Emit `chat.message` (immediately for global lines, at the next tick for the others). */
void Say_Log(int client, const char[] message, bool global, bool teamOnly)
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
	payload.SetBool("teamOnly", teamOnly);
	payload.SetInt("team", GetClientTeam(client));
	payload.SetString("map", map);
	TitanAPI_Emit(client, TITAN_EV_CHAT_MESSAGE, payload, global ? TitanEmit_Immediate : TITAN_EV_CHAT_MESSAGE_FLAGS);
	delete payload;
	if (!global)
	{
		Say_RequestFlush();
	}
}

/** "*DEAD* " part: the equipped tag when there is one, else the legacy text; spectators only with a tag. */
static void Say_StateTag(int client, bool dead, bool spectator, char[] out, int maxlen)
{
	out[0] = '\0';
	if (dead)
	{
		if (g_Cache[client].deadTag[0] != '\0')
		{
			Format(out, maxlen, "\x07%s%s\x01 ", g_Cache[client].deadTagColor, g_Cache[client].deadTag);
		}
		else
		{
			strcopy(out, maxlen, "*DEAD* ");
		}
	}
	else if (spectator && g_Cache[client].specTag[0] != '\0')
	{
		Format(out, maxlen, "\x07%s%s\x01 ", g_Cache[client].specTagColor, g_Cache[client].specTag);
	}
}

/** " : " between name and message, or the equipped Prefix Divider. */
static void Say_Divider(int client, char[] out, int maxlen)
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

/** Format and deliver one chat line of `client` (also used by chat bubbles, bubbles.sp). */
void Say_Broadcast(int client, const char[] original, bool teamOnly, bool spoiler)
{
	char message[CHAT_MAX_FORMATTED];
	strcopy(message, sizeof(message), original);
	Chat_StripColorBytes(message);
	Lenny_ApplyEasterEggs(message, sizeof(message));
	Say_Mentions(client, message, sizeof(message));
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

	char name[CHAT_MAX_FORMATTED], line[CHAT_MAX_FORMATTED], state[96], divider[48];
	Format_ChatName(client, name, sizeof(name));
	int team = GetClientTeam(client);
	bool dead = !IsPlayerAlive(client) && team > 1;
	Say_StateTag(client, dead, team <= 1, state, sizeof(state));
	Say_Divider(client, divider, sizeof(divider));
	Format(line, sizeof(line), "\x01%s%s%s%s%s", state, teamOnly ? "(TEAM) " : "", name, divider, message);

	for (int target = 1; target <= MaxClients; target++)
	{
		if (!IsClientInGame(target) || IsFakeClient(target))
		{
			continue;
		}
		if (teamOnly && GetClientTeam(target) != team)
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
