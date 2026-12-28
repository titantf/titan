// The one function of Multi-Colors that JSE Tracker calls, with the color names it uses (titantf/titan#3540).
#if defined _multicolors_included
 #endinput
#endif
#define _multicolors_included

stock void CReplyToCommand(int client, const char[] format, any ...)
{
	char text[512];
	SetGlobalTransTarget(client);
	VFormat(text, sizeof(text), format, 3);

	static const char names[][] = {"{dodgerblue}", "{lightgray}", "{limegreen}", "{lime}", "{white}", "{yellow}"};
	static const char colors[][] = {"\x071E90FF", "\x07D3D3D3", "\x0732CD32", "\x0700FF00", "\x07FFFFFF", "\x07FFFF00"};
	bool chat = client > 0 && GetCmdReplySource() == SM_REPLY_TO_CHAT;
	for (int i = 0; i < sizeof(names); i++)
	{
		ReplaceString(text, sizeof(text), names[i], chat ? colors[i] : "");
	}

	// A chat line only shows colors after a \x01 at its start.
	if (chat)
	{
		PrintToChat(client, "\x01%s", text);
	}
	else
	{
		ReplyToCommand(client, "%s", text);
	}
}
