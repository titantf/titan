// Moving a player to another server: `!hop` (titan-hop/join.sp) and a party
// whose server is ready (titan-players/party_ready.sp).
//
// Why `redirect` plus a printed `connect` line, not the askconnect box:
// - DisplayAskConnectBox only shows in TF2 when the client has set
//   cl_showpluginmessages 1; Valve changed its default to 0 (SourceMod
//   documents the box as broken on most newer games), so almost nobody sees
//   it and the hop silently does nothing.
// - The server-sent `redirect <host:port>` client command still moves the
//   player, except when they joined this server from the Internet tab of the
//   server browser (cl_connectmethod "serverbrowser_internet"), where TF2
//   ignores it. That is the community serverhop's own rule (JoinedSenses
//   TF2-ServerHop, the plugin titan-hop replaces).
// So the plugin always sends `redirect`, and always prints the `connect`
// command in chat and console as the manual fallback, with the reason when
// the client is known to ignore the redirect.
#if defined _titan_common_connect_included
 #endinput
#endif
#define _titan_common_connect_included

#include <titan/common/chat>
#include <titan/common/tag>

/** Only host[:port] characters (letters, digits, '.', '-', '_', ':'), nothing a client command could split on. */
stock bool Titan_IsSafeAddress(const char[] address)
{
	int len = strlen(address);
	if (len == 0 || len > 63)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = address[i];
		if (!IsCharAlpha(c) && !IsCharNumeric(c) && c != '.' && c != '-' && c != ':' && c != '_')
		{
			return false;
		}
	}
	return true;
}

/**
 * Redirect `client` to `address` and print the manual `connect` line. `name` is
 * sanitised website text. False, and the player is told, for an address that is
 * no address.
 */
stock bool Titan_ConnectTo(int client, const char[] name, const char[] address)
{
	if (!Titan_IsSafeAddress(address))
	{
		Titan_PrintToChat(client, "This server cannot be joined from here. Find it on titan.tf/servers.");
		LogError("Refused an unsafe connect address for %s", name);
		return false;
	}
	char method[64];
	if (!GetClientInfo(client, "cl_connectmethod", method, sizeof(method)))
	{
		method[0] = 0;
	}
	Titan_PrintToChat(client, "Joining %s%s%s ...", TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT);
	if (StrEqual(method, "serverbrowser_internet"))
	{
		Titan_PrintToChat(client, "You joined from the Internet tab, so your game may not let us move you.");
	}
	Titan_PrintToChat(client, "If nothing happens, open the console and type: %sconnect %s", TITAN_COLOR_TAG, address);
	PrintToConsole(client, "%sServer hop: connect %s", TITAN_TAG_PLAIN, address);
	ClientCommand(client, "redirect %s", address);
	return true;
}
