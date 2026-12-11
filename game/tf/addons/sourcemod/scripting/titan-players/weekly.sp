// titan-players: weekly playtime rewards display (legacy
// titan/item/function/weekly.sp, sole owner). The server grants the 10/25/50 h
// rewards in the `playtime` counter handler and sends the
// `players.weeklyReward` notice; this shows the legacy reward panel.

void Weekly_OnReward(int client, JSONObject data)
{
	if (!Players_IsHuman(client) || data == null)
	{
		return;
	}
	int hours = data.GetInt("hours");
	char text[256];
	switch (hours)
	{
		case 10: strcopy(text, sizeof(text), "Epic!\nYou have unlocked the following rewards\nfor having played here 10 hours this week.\n \n - Epic Chest\n \n");
		case 25: strcopy(text, sizeof(text), "Legendary!\nYou have unlocked the following rewards\nfor having played here 25 hours this week.\n \n - Legendary Chest\n \n");
		case 50: strcopy(text, sizeof(text), "Wow!\nYou have unlocked the following rewards\nfor having played here 50 hours this week.\n \n - Legendary Chest\n - 3x Supply Drop Fragments\n \n");
		default: return;
	}
	Panel panel = new Panel();
	panel.DrawText(text);
	panel.DrawItem("Continue", ITEMDRAW_CONTROL);
	panel.Send(client, Panel_Nothing, MENU_TIME_FOREVER);
	delete panel;
	switch (hours)
	{
		case 10: g_Player[client].weekly10 = true;
		case 25: g_Player[client].weekly25 = true;
		case 50: g_Player[client].weekly50 = true;
	}
}

public int Panel_Nothing(Menu menu, MenuAction action, int param1, int param2)
{
	return 0;
}
