// titan-chat: small stocks (game mode detection, seasons, text helpers, SayText2).

#include <titan/common/string>
#include <titan/common/number>
#include <titan/common/format>
#include <titan/common/chat>

enum Season
{
	Season_Christmas = 0,
	Season_AprilFools
}

/** Legacy date windows (titan/stock/event.sp): Christmas 25 Nov – 5 Jan, April Fools 1 – 8 Apr. */
stock bool Season_IsActive(Season season)
{
	char buffer[8];
	FormatTime(buffer, sizeof(buffer), "%m", GetTime());
	int month = StringToInt(buffer);
	FormatTime(buffer, sizeof(buffer), "%d", GetTime());
	int day = StringToInt(buffer);
	switch (season)
	{
		case Season_Christmas:
		{
			return (month == 11 && day >= 25) || month == 12 || (month == 1 && day <= 5);
		}
		case Season_AprilFools:
		{
			return month == 4 && day <= 8;
		}
	}
	return false;
}

/** `sm_servertype` of the server (set by the server config), "" when the cvar does not exist. */
stock void Chat_ServerType(char[] buffer, int maxlen)
{
	buffer[0] = '\0';
	ConVar cv = FindConVar("sm_servertype");
	if (cv != null)
	{
		cv.GetString(buffer, maxlen);
	}
}

stock bool Chat_ServerTypeContains(const char[] needle)
{
	char type[64];
	Chat_ServerType(type, sizeof(type));
	return StrContains(type, needle, false) != -1;
}

stock bool Chat_MapContains(const char[] needle)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return StrContains(map, needle, false) != -1;
}

stock bool Chat_IsMvM()
{
	return Chat_MapContains("mvm_") || Chat_ServerTypeContains("Attack on Teufort");
}

stock bool Chat_IsDodgeball()
{
	return Chat_ServerTypeContains("Dodgeball") || Chat_MapContains("tfdb_");
}

/** Bots may be renamed (legacy g_bIsNotBotMode: not MvM, not tower defense, not bowling). */
stock bool Chat_IsNotBotMode()
{
	return GameRules_GetProp("m_bPlayingMannVsMachine") == 0 && !Chat_MapContains("mvm_")
		&& !Chat_MapContains("td_") && !Chat_MapContains("bowl_");
}

/** Removes SayText colour bytes (\x01-\x08) a client could inject. */
stock void Chat_StripColorBytes(char[] text)
{
	int w = 0;
	for (int r = 0; text[r] != '\0'; r++)
	{
		if (text[r] >= 1 && text[r] <= 8)
		{
			continue;
		}
		text[w++] = text[r];
	}
	text[w] = '\0';
}

/** `count` hex digits at `text[at]`. */
static bool Chat_IsHexRun(const char[] text, int at, int count)
{
	for (int i = 0; i < count; i++)
	{
		int c = CharToLower(text[at + i]);
		if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')))
		{
			return false;
		}
	}
	return true;
}

/**
 * A styled line from another server (cross-server chat, titantf/titan#813):
 * keeps the colour codes the chat formatter writes (\x01 reset, \x07RRGGBB,
 * \x08RRGGBBAA) and removes every other control byte and any colour byte
 * without its full hex digits, so a relayed line can only colour text.
 */
stock void Chat_CleanStyled(char[] text)
{
	int w = 0;
	for (int r = 0; text[r] != '\0'; r++)
	{
		int c = text[r] & 0xFF;
		if (c == 7 || c == 8)
		{
			if (!Chat_IsHexRun(text, r + 1, c == 7 ? 6 : 8))
			{
				continue;
			}
		}
		else if ((c < 0x20 && c != 1) || c == 0x7F)
		{
			continue;
		}
		text[w++] = text[r];
	}
	text[w] = '\0';
}

/**
 * A line that went through Chat_CleanStyled, without its colours: the server
 * console prints no control bytes, so their hex digits would stay in the text.
 */
stock void Chat_PlainStyled(const char[] styled, char[] out, int maxlen)
{
	int w = 0;
	for (int r = 0; styled[r] != '\0' && w < maxlen - 1; r++)
	{
		int c = styled[r] & 0xFF;
		int digits = c == 7 ? 6 : c == 8 ? 8 : 0;
		if (digits > 0 && Chat_IsHexRun(styled, r + 1, digits))
		{
			r += digits;
		}
		else if (c >= 0x20)
		{
			out[w++] = styled[r];
		}
	}
	out[w] = '\0';
}

/**
 * Legacy colour escapes typed in chat: "\#RRGGBB" → \x07RRGGBB and
 * "\##RRGGBBAA" → \x08RRGGBBAA, only when followed by valid hex digits.
 */
stock void Chat_ApplyColorEscapes(char[] text, int maxlen)
{
	char out[CHAT_MAX_FORMATTED];
	int w = 0;
	for (int r = 0; text[r] != '\0' && w < sizeof(out) - 1; r++)
	{
		if (text[r] == '\\' && text[r + 1] == '#')
		{
			bool alpha = text[r + 2] == '#';
			int start = r + (alpha ? 3 : 2);
			int need = alpha ? 8 : 6;
			bool ok = true;
			for (int i = 0; i < need; i++)
			{
				int c = CharToLower(text[start + i]);
				if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')))
				{
					ok = false;
					break;
				}
			}
			if (ok)
			{
				out[w++] = alpha ? 8 : 7;
				r = start - 1;
				continue;
			}
		}
		out[w++] = text[r];
	}
	out[w] = '\0';
	strcopy(text, maxlen, out);
}

/**
 * A raw chat line to one client (SayText2, honours the client's chat filters).
 * A line longer than one SayText2 goes out in parts (include/titan/common/chatsplit.inc,
 * #105): the rest continues on the next line in the same colour instead of
 * being cut off. Each part is tidied by Titan_TidyChatLine (no colour code at its end, #747).
 */
stock void Chat_SendRaw(int target, int author, const char[] text)
{
	char part[TITAN_CHAT_LINE_BYTES];
	int pos = 0;
	int clients[1];
	clients[0] = target;
	for (int n = 0; n < TITAN_CHAT_MAX_PARTS; n++)
	{
		int start = pos;
		int len = Titan_NextChatPart(text, pos, part, sizeof(part));
		if (pos <= start)
		{
			break;
		}
		if (len == 0)
		{
			continue;
		}
		Handle msg = StartMessageEx(GetUserMessageId("SayText2"), clients, 1, USERMSG_RELIABLE | USERMSG_BLOCKHOOKS);
		if (msg == null)
		{
			return;
		}
		BfWrite bf = UserMessageToBfWrite(msg);
		bf.WriteByte(author);
		bf.WriteByte(true);
		bf.WriteString(part);
		EndMessage();
	}
}

/** Tagged plugin message (format is plugin text; user/remote text only as arguments). */
stock void Chat_Reply(int client, const char[] format, any ...)
{
	char buffer[CHAT_MAX_FORMATTED];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	if (client == 0)
	{
		PrintToServer("%s", buffer);
		return;
	}
	Titan_PrintLine(client, CHAT_TAG ... " ", buffer);
}

stock bool Chat_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/** Gagged by staff or a vote (basecomm), or for a moment by the anti-spam (say.sp). */
stock bool Chat_IsGagged(int client)
{
	return g_fSpamGagUntil[client] > GetEngineTime() || (g_bBaseComm && BaseComm_IsClientGagged(client));
}

/**
 * Legacy FindTargetByName: a unique player whose name contains `pattern`, or
 * whose userid matches "#<id>". Returns 0 when nobody or several match.
 */
stock int Chat_FindTarget(const char[] pattern)
{
	if (pattern[0] == '\0')
	{
		return 0;
	}
	bool byUserId = pattern[0] == '#';
	int found = 0;
	int count = 0;
	char name[MAX_NAME_LENGTH];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i))
		{
			continue;
		}
		bool match;
		if (byUserId)
		{
			match = !IsFakeClient(i) && StringToInt(pattern[1]) == GetClientUserId(i);
		}
		else
		{
			GetClientName(i, name, sizeof(name));
			match = StrContains(name, pattern, false) != -1;
		}
		if (match)
		{
			found = i;
			count++;
		}
	}
	return count == 1 ? found : 0;
}

/** The party menu of titan-players (#2202). */
stock void Chat_OpenPartyMenu(int client)
{
	if (CommandExists("sm_party"))
	{
		FakeClientCommand(client, "sm_party");
	}
}
