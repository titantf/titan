// titan-players: win runs (titantf/titan#213). After a round or an MvM mission
// that counted, the server sends the `winrun.result` notice ({ text, won,
// ended }) to each player in a run: one line with the wins, the losses left and
// the next reward, or what the run paid. The menu is `!winrun` (player_menus.sp).

void WinRun_OnResult(int client, JSONObject data)
{
	if (!Players_IsHuman(client) || data == null)
	{
		return;
	}
	char text[200];
	if (!data.GetString("text", text, sizeof(text)))
	{
		return;
	}
	TitanAPI_SanitizeRemoteText(text, sizeof(text));
	if (text[0] == '\0')
	{
		return;
	}
	PrintToChat(client, "\x01%s%s", C_WHITE, text);
	if (data.GetBool("ended"))
	{
		EmitSoundToClient(client, "ui/quest_alert.wav");
	}
}
