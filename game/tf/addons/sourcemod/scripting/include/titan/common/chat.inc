// Shared chat helpers (ported from titan/function/broadcast.sp + gamemessage.sp).
// FROZEN for domains (§10.1.1). Text that came from the website MUST go through
// Titan_PrintRemote* (TitanAPI_SanitizeRemoteText + printed as "%s", never as a format).
#if defined _titan_common_chat_included
 #endinput
#endif
#define _titan_common_chat_included

#include <titan/api>

/** "\x07RRGGBB" color escapes (TF2 SayText2). */
#define TITAN_COLOR_TAG     "\x0700BFFF"
#define TITAN_COLOR_DEFAULT "\x01"
#define TITAN_COLOR_GOOD    "\x0732CD32"
#define TITAN_COLOR_BAD     "\x07FF4040"
#define TITAN_COLOR_GOLD    "\x07FFD700"

#define TITAN_CHAT_TAG TITAN_COLOR_TAG ... "[Titan] " ... TITAN_COLOR_DEFAULT

/** Tagged chat message to one client (format is plugin-controlled text only). */
stock void Titan_PrintToChat(int client, const char[] format, any ...)
{
	char buffer[254];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	PrintToChat(client, "%s%s", TITAN_CHAT_TAG, buffer);
}

stock void Titan_PrintToChatAll(const char[] format, any ...)
{
	char buffer[254];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client))
		{
			SetGlobalTransTarget(client);
			VFormat(buffer, sizeof(buffer), format, 2);
			PrintToChat(client, "%s%s", TITAN_CHAT_TAG, buffer);
		}
	}
}

/**
 * Print website text (news, global chat, welcome, sponsor) safely: sanitised
 * with TitanAPI_SanitizeRemoteText and passed as an argument, never a format.
 * `client` 0 = everyone.
 */
stock void Titan_PrintRemote(int client, const char[] prefix, const char[] remoteText)
{
	char text[254];
	strcopy(text, sizeof(text), remoteText);
	TitanAPI_SanitizeRemoteText(text, sizeof(text));
	if (client == 0)
	{
		PrintToChatAll("%s%s%s%s", TITAN_CHAT_TAG, prefix, TITAN_COLOR_DEFAULT, text);
	}
	else
	{
		PrintToChat(client, "%s%s%s%s", TITAN_CHAT_TAG, prefix, TITAN_COLOR_DEFAULT, text);
	}
}

/** Centered HUD hint (legacy game message helper). */
stock void Titan_PrintHint(int client, const char[] format, any ...)
{
	char buffer[254];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	PrintHintText(client, "%s", buffer);
}
