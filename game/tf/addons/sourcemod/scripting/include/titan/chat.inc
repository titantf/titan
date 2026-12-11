// titan-chat interface (docs/game/ARCHITECTURE.md §10.3). FROZEN: implemented by
// titan-chat (sole owner of the say/say_team hooks); used optionally by
// titan-plus and titan-players.
#if defined _titan_chat_included
 #endinput
#endif
#define _titan_chat_included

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
}
#endif
