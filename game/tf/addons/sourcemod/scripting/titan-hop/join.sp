// titan-hop: moving a player to the chosen server. How that works, and why, is in
// include/titan/common/connect.inc.

/**
 * Send `client` to `address` (a Titan server or a partner's open server) and
 * tell the others. `name` is sanitised website text.
 */
void Join_ConnectTo(int client, const char[] name, const char[] address)
{
	if (Titan_ConnectTo(client, name, address))
	{
		Join_Announce(client, name);
	}
}

/** Tell everyone where the player hopped to, as the old serverhop did (titantf/titan#1105). */
static void Join_Announce(int client, const char[] name)
{
	if (!g_cvBroadcastHops.BoolValue)
	{
		return;
	}
	char who[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, who, sizeof(who));
	Titan_PrintNamed(0, "%s is hopping to %s%s%s (!hop)", who, TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT);
}
