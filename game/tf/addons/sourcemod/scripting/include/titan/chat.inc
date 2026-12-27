// titan-chat interface (docs/game/ARCHITECTURE.md §10.3). FROZEN: implemented by
// titan-chat (sole owner of the say/say_team hooks); used optionally by
// titan-plus and titan-players.
#if defined _titan_chat_included
 #endinput
#endif
#define _titan_chat_included

#include <titan/common/nametext>

typeset TitanChatInputCallback
{
	function void (int client, const char[] text, any data);
};

/**
 * Capture the client's NEXT chat line instead of broadcasting it (e.g. Titan+ tag
 * entry). Returns false when another capture is active. The callback receives ""
 * when the capture times out or the client leaves.
 */
native bool TitanChat_CaptureInput(int client, TitanChatInputCallback cb, any data = 0, float timeout = 30.0);

/** Cancel an active capture (the callback is not called). */
native void TitanChat_CancelCapture(int client);

/**
 * True when nobody else may see `text`, the chat line `client` types now: a private
 * message (`!dm`, #1967), a line to their party (`!pc`, #2202) or an answer to a menu. A plugin that shows chat lines, sends
 * them on or reacts to them in front of others asks this in OnClientSayCommand and in
 * OnClientSayCommand_Post.
 */
native bool TitanChat_IsPrivate(int client, const char[] text);

/**
 * The player's name as chat shows it: title, name tags, symbols and name
 * colour, ending in white. In a small buffer it has fewer colours, never half a
 * colour code or letter (#1644). False when the client is not in game.
 */
native bool TitanChat_FormatName(int client, char[] buffer, int maxlen);

/**
 * A player typed "!word" or "/word" and no command has that name (#1959). A plugin that answers such
 * words itself (a say sound, a vote's word) returns Plugin_Handled when this is one of them, so the
 * player is not asked "Did you mean ...?". `word` is in lower case, without "!" or "/"; `line` is the
 * whole chat line. Called a frame after the line, so OnClientSayCommand has already run.
 */
forward Action TitanChat_OnUnknownCommand(int client, const char[] word, const char[] line);

/** Room for a styled name (titan-chat CHAT_MAX_NAME plus the closing white). */
#define TITAN_CHAT_NAME_BYTES 200

/**
 * Styled name for every chat line about a player (#747): the one shared
 * formatter, so a name looks the same in chat, notices and command lines.
 * Without titan-chat it is the plain name in `fallbackColor`, then white. Both
 * ways the name has no line breaks or block filler (Titan_CleanNameText, #1537).
 */
stock void TitanChat_StyledName(int client, char[] buffer, int maxlen, const char[] fallbackColor = "\x0799CCFF")
{
	if (GetFeatureStatus(FeatureType_Native, "TitanChat_FormatName") == FeatureStatus_Available
		&& TitanChat_FormatName(client, buffer, maxlen))
	{
		return;
	}
	char name[MAX_NAME_LENGTH];
	Titan_CleanClientName(client, name, sizeof(name));
	char styled[MAX_NAME_LENGTH + 24];
	FormatEx(styled, sizeof(styled), "%s%s\x07FFFFFF", fallbackColor, name);
	Titan_FitStyled(styled, maxlen);
	strcopy(buffer, maxlen, styled);
}

/** The same without titan-chat: then nothing is private. */
stock bool TitanChat_KeepsPrivate(int client, const char[] text)
{
	return GetFeatureStatus(FeatureType_Native, "TitanChat_IsPrivate") == FeatureStatus_Available
		&& TitanChat_IsPrivate(client, text);
}

public SharedPlugin __pl_titan_chat = { name = "titan-chat", file = "titan-chat.smx",
#if defined REQUIRE_PLUGIN
	required = 1,
#else
	required = 0,
#endif
};

#if !defined REQUIRE_PLUGIN
public void __pl_titan_chat_SetNTVOptional()
{
	MarkNativeAsOptional("TitanChat_CaptureInput");
	MarkNativeAsOptional("TitanChat_CancelCapture");
	MarkNativeAsOptional("TitanChat_FormatName");
	MarkNativeAsOptional("TitanChat_IsPrivate");
}
#endif
