// titan-players: party invites (#494). A leader on the website's party board
// invites a player; the server queues the `party.invite` notice for the game
// server that player is on ({ from, title }). It is printed to that player
// only. The invite also sits in their website notifications (!inbox), where
// they join it.

void Party_OnInvite(int client, JSONObject data)
{
	if (!Players_IsHuman(client) || data == null)
	{
		return;
	}
	char from[64], title[96];
	if (!data.GetString("from", from, sizeof(from)) || !data.GetString("title", title, sizeof(title)))
	{
		return;
	}
	TitanAPI_SanitizeRemoteText(from, sizeof(from));
	TitanAPI_SanitizeRemoteText(title, sizeof(title));
	if (from[0] == '\0' || title[0] == '\0')
	{
		return;
	}
	PrintToChat(client, "%s %s%s%s invited you to their party: %s%s", CHAT_TAG, C_BLUE, from, C_WHITE, C_LIGHTYELLOW, title);
	PrintToChat(client, "%s Type %s!inbox%s to join.", CHAT_TAG, C_BLUE, C_WHITE);
	EmitSoundToClient(client, "ui/quest_alert.wav");
}
