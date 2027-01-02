// Shared chat helpers (ported from titan/function/broadcast.sp + gamemessage.sp).
// FROZEN for domains (§10.1.1). Text that came from the website MUST go through
// Titan_PrintRemote* (TitanAPI_SanitizeRemoteText + printed as "%s", never as a format).
#if defined _titan_common_chat_included
 #endinput
#endif
#define _titan_common_chat_included

#include <titan/api>
#include <titan/common/tag>

/** "\x07RRGGBB" color escapes (TF2 SayText2): the old titanblue, titanwhite, titangreen2, red and titanlightyellow. */
#define TITAN_COLOR_TAG     "\x074BDEFF"
#define TITAN_COLOR_DEFAULT "\x07FFFFFF"
#define TITAN_COLOR_GOOD    "\x0764E765"
#define TITAN_COLOR_BAD     "\x07FF4040"
#define TITAN_COLOR_GOLD    "\x07E0DA66"

/** "titan.tf | " (titantf/titan#664), the one chat tag: titan/common/tag.inc. */
#define TITAN_CHAT_TAG TITAN_TAG

/**
 * Buffer size for the longest chat line TF2 delivers: a SayText2 user message
 * holds 255 bytes, two go to the author and the chat flag, one to the closing NUL.
 */
#define TITAN_CHAT_LINE_BYTES 253

/**
 * The same for PrintToChat (#1991): TF2 gets it as a TextMsg, which also holds
 * the kind of message and four empty texts. The server drops a longer line.
 */
#define TITAN_CHAT_PRINT_BYTES 250

/** Buffer size for a line before it is fitted (#2016): two styled names (TITAN_CHAT_NAME_BYTES) and the text. */
#define TITAN_CHAT_FULL_BYTES 768

/** Most parts one line is sent in: enough for TITAN_CHAT_FULL_BYTES. */
#define TITAN_CHAT_MAX_PARTS 4

#include <titan/common/chatsplit>

/**
 * Makes a chat line safe for the TF2 client (#747) and returns its new length:
 * - cuts it to `maxBytes` - 1 bytes at a whole UTF-8 character,
 * - drops a colour code that the cut left short,
 * - drops the colour codes at the end. The client reads "\x07RRGGBB" and
 *   "\x08RRGGBBAA" only when text follows them; a code at the very end shows
 *   as its hex digits, so "is AFK\x07FFFFFF" read "is AFKFFFFFF".
 */
stock int Titan_TidyChatLine(char[] text, int maxBytes = TITAN_CHAT_LINE_BYTES)
{
	int len = strlen(text);
	if (len > maxBytes - 1)
	{
		len = maxBytes - 1;
		while (len > 0 && (text[len] & 0xC0) == 0x80)
		{
			len--;
		}
	}
	int keep = 0;
	int i = 0;
	while (i < len)
	{
		int c = text[i];
		if (c == 7 || c == 8)
		{
			int code = c == 7 ? 7 : 9;
			if (i + code > len)
			{
				break;
			}
			i += code;
			continue;
		}
		i++;
		if (c > 6 || c < 1)
		{
			keep = i;
		}
	}
	text[keep] = '\0';
	return keep;
}

/**
 * Chat message with the tag: the answer to this player's command or menu, a refusal or an error. The format is
 * plugin text only. Everything else has no tag (#7027): Titan_PrintPlain, and Titan_PrintPlainAll for everybody.
 */
stock void Titan_PrintToChat(int client, const char[] format, any ...)
{
	char buffer[TITAN_CHAT_FULL_BYTES];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	Titan_PrintLine(client, TITAN_CHAT_TAG, buffer);
}

/** Chat message without the tag (game events, rewards, hints, lines with a player's styled name), in titanwhite. */
stock void Titan_PrintPlain(int client, const char[] format, any ...)
{
	char buffer[TITAN_CHAT_FULL_BYTES];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	Titan_PrintLine(client, TITAN_PLAIN, buffer);
}

stock void Titan_PrintPlainAll(const char[] format, any ...)
{
	char buffer[TITAN_CHAT_FULL_BYTES];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client))
		{
			SetGlobalTransTarget(client);
			VFormat(buffer, sizeof(buffer), format, 2);
			Titan_PrintLine(client, TITAN_PLAIN, buffer);
		}
	}
}

/**
 * PrintToChat or PrintToChatAll (`client` 0 = everyone) for a line that brings its
 * own colours and holds a styled player name (#747). The format is plugin text only.
 */
stock void Titan_PrintNamed(int client, const char[] format, any ...)
{
	char line[TITAN_CHAT_FULL_BYTES];
	SetGlobalTransTarget(client == 0 ? LANG_SERVER : client);
	VFormat(line, sizeof(line), format, 3);
	Titan_PrintLine(client, "", line);
}

/**
 * One finished chat line, `prefix` then `text` (`client` 0 = everyone). Its words
 * always arrive whole (#2016): a gradient name alone can take 200 bytes, so a line
 * that is too long loses colour steps of the name first (Titan_FitChatLine), and
 * goes on in a second line when that is not enough (Titan_NextChatPart).
 */
stock void Titan_PrintLine(int client, const char[] prefix, const char[] text)
{
	char line[TITAN_CHAT_FULL_BYTES], part[TITAN_CHAT_PRINT_BYTES];
	FormatEx(line, sizeof(line), "%s%s", prefix, text);
	Titan_FitChatLine(line, sizeof(part));
	int pos = 0;
	for (int n = 0; n < TITAN_CHAT_MAX_PARTS && line[pos] != '\0'; n++)
	{
		if (Titan_NextChatPart(line, pos, part, sizeof(part)) == 0)
		{
			continue;
		}
		if (client == 0)
		{
			PrintToChatAll("%s", part);
		}
		else
		{
			PrintToChat(client, "%s", part);
		}
	}
}

/**
 * Print website text (news, global chat, welcome, sponsor) safely: sanitised
 * with TitanAPI_SanitizeRemoteText and passed as an argument, never a format.
 * `client` 0 = everyone. No tag, as in the old plugins.
 */
stock void Titan_PrintRemote(int client, const char[] prefix, const char[] remoteText)
{
	char text[TITAN_CHAT_FULL_BYTES];
	strcopy(text, sizeof(text), remoteText);
	TitanAPI_SanitizeRemoteText(text, sizeof(text));
	char start[TITAN_CHAT_LINE_BYTES];
	FormatEx(start, sizeof(start), "\x01%s%s", prefix, TITAN_COLOR_DEFAULT);
	Titan_PrintLine(client, start, text);
}

/** Centered HUD hint (legacy game message helper). */
stock void Titan_PrintHint(int client, const char[] format, any ...)
{
	char buffer[254];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	PrintHintText(client, "%s", buffer);
}
