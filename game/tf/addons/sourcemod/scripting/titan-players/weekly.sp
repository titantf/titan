// titan-players: weekly playtime rewards display (legacy
// titan/item/function/weekly.sp, sole owner). The server grants the 10/25/50 h
// rewards in the `playtime` counter handler and sends the
// `players.weeklyReward` notice; this shows the legacy reward panel and
// announces each granted item. The panel lists the notice `label` ("Epic Chest
// + Supply Drop Fragment") and the chat lines its `items` (name, quality, qty),
// both from WEEKLY_REWARD_TIERS, so new rewards need no plugin change.
// The panel opens by itself, so its button is on 0: 1 to 6 are weapon keys (#3935).

#include <titan/menu>

void Weekly_OnReward(int client, JSONObject data)
{
	if (!Players_IsHuman(client) || data == null)
	{
		return;
	}
	int hours = data.GetInt("hours");
	char label[160];
	if (!data.GetString("label", label, sizeof(label)) || label[0] == '\0')
	{
		return;
	}
	TitanAPI_SanitizeRemoteText(label, sizeof(label));
	ReplaceString(label, sizeof(label), " + ", "\n - ");
	char heading[16];
	switch (hours)
	{
		case 10: strcopy(heading, sizeof(heading), "Epic!");
		case 25: strcopy(heading, sizeof(heading), "Legendary!");
		case 50: strcopy(heading, sizeof(heading), "Wow!");
		default: strcopy(heading, sizeof(heading), "Well played!");
	}
	char text[512];
	Format(text, sizeof(text), "%s\nYou have unlocked the following rewards\nfor having played here %d hours in 7 days.\n \n - %s\n \n", heading, hours, label);
	Panel panel = new Panel();
	panel.DrawText(text);
	panel.CurrentKey = TITAN_MENU_KEY_EXIT;
	panel.DrawItem("Continue", ITEMDRAW_CONTROL);
	panel.Send(client, Panel_Nothing, MENU_TIME_FOREVER);
	delete panel;
	Weekly_Announce(client, hours, data);
	switch (hours)
	{
		case 10: g_Player[client].weekly10 = true;
		case 25: g_Player[client].weekly25 = true;
		case 50: g_Player[client].weekly50 = true;
	}
}

/**
 * Legacy Item_Create(..., "earned from playing N hours in 7 days", ...) lines:
 * the rewards the server granted (the notice `items`), announced through
 * titan-items to everyone with item notifications on. "Epic Chest" of quality
 * "Epic" shows as "Chest" in the Epic colour, as the legacy line did.
 */
static void Weekly_Announce(int client, int hours, JSONObject data)
{
	if (!LibraryExists(TITAN_ITEMS_LIBRARY) || !data.HasKey("items"))
	{
		return;
	}
	JSONArray items = view_as<JSONArray>(data.Get("items"));
	if (items == null)
	{
		return;
	}
	char method[64];
	Format(method, sizeof(method), "earned from playing %d hours in 7 days", hours);
	char name[64], quality[32];
	for (int i = 0; i < items.Length; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		if (item == null)
		{
			continue;
		}
		int qty = item.GetInt("qty");
		bool ok = item.GetString("name", name, sizeof(name)) && item.GetString("quality", quality, sizeof(quality));
		delete item;
		if (!ok || qty < 1)
		{
			continue;
		}
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		TitanAPI_SanitizeRemoteText(quality, sizeof(quality));
		int skip = 0;
		int len = strlen(quality);
		if (len > 0 && strncmp(name, quality, len) == 0 && name[len] == ' ')
		{
			skip = len + 1;
		}
		TitanItems_AnnounceItem(client, method, quality, name[skip], qty);
	}
	delete items;
}

public int Panel_Nothing(Menu menu, MenuAction action, int param1, int param2)
{
	return 0;
}
