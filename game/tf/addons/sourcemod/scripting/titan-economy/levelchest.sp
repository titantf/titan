// The level-up panel of a player whose chests open by themselves (#2281) says
// what was in the chest (#7029). The chest is not opened here: the server opens
// every new chest itself, once, within seconds, and tells it in the notice
// `economy.welcomeBoost` with `opened { kind, count, more, items [{ from, name,
// quality, qty, given }] }`, the best item first and `more` besides it, next to
// `text`, a line for the player alone. `qty` chests of that name gave `given` items.
//
// Everyone on the server reads the line of a chest opened by hand (#7055,
// titan-store/reveal.sp): "<player> has unboxed: <item> and 3 more", one line for
// one result, logged as `[auto-open]`. A Pet Egg "has hatched". The player does not
// get it when the level-up panel already shows it.
//
// The panel comes up at once with "Opening your chest...". When the notice
// comes and the panel is still on the screen, its line is changed in place;
// when it is gone, the player reads the chat line too. No panel comes up for it.
// A chest that stayed closed (`count` 0) tells only its player. Each result of a
// level-up is one log line,
// `[level-reward] ... Rare Chest gave Strange Rocket Launcher (Mythic)`.

/** After this long without a result the panel says that it takes longer. */
#define LEVELCHEST_SLOW 20.0
/** Room for the panel without its last line: panel and line fit TITAN_PANEL_BYTES. */
#define LEVELCHEST_BODY 360
/** An item name, and a chest with its item: the server never cuts a name (#7055). */
#define LEVELCHEST_NAME 192
#define LEVELCHEST_LINE 320

enum struct LevelChest
{
	int level;      // the level whose chests are awaited, 0 = none
	bool many;      // more than one chest
	bool onScreen;  // the panel with "Opening your chest..." is still up
	char names[256]; // "|Epic Chest|Rare Chest|"
	char title[24];
	char body[LEVELCHEST_BODY];
}

static LevelChest s_LevelChest[MAXPLAYERS + 1];
static Handle s_hLevelChestSlow[MAXPLAYERS + 1];

void LevelChest_Reset(int client)
{
	s_LevelChest[client].level = 0;
	s_LevelChest[client].onScreen = false;
	delete s_hLevelChestSlow[client];
}

/** Whether new chests of the player open by themselves. */
bool LevelChest_On(int client)
{
	int on;
	return g_bApi && TitanAPI_GetSetting(client, "autoOpenChests", on) && on != 0;
}

/** From now on the next result with one of these chests is the one of this level-up. */
void LevelChest_Await(int client, int level, const char[] chest, int chests, JSONObject data)
{
	LevelChest_Reset(client);
	s_LevelChest[client].level = level;
	s_LevelChest[client].many = chests > 1;
	FormatEx(s_LevelChest[client].names, sizeof(LevelChest::names), "|%s Chest|", chest);
	s_hLevelChestSlow[client] = CreateTimer(LEVELCHEST_SLOW, Timer_LevelChestSlow, GetClientUserId(client));

	JSONArray list = data.HasKey("chests") ? view_as<JSONArray>(data.Get("chests")) : null;
	if (list == null)
	{
		return;
	}
	char rarity[32];
	for (int i = 0; i < list.Length; i++)
	{
		JSONObject entry = view_as<JSONObject>(list.Get(i));
		entry.GetString("rarity", rarity, sizeof(rarity));
		delete entry;
		Format(s_LevelChest[client].names, sizeof(LevelChest::names), "%s%s Chest|", s_LevelChest[client].names, rarity);
	}
	delete list;
}

/** The level-up panel, with "Opening your chest..." as its last line. */
void LevelChest_Panel(int client, const char[] title, const char[] body)
{
	strcopy(s_LevelChest[client].title, sizeof(LevelChest::title), title);
	strcopy(s_LevelChest[client].body, sizeof(LevelChest::body), body);
	LevelChest_Draw(client, s_LevelChest[client].many ? "Opening your chests..." : "Opening your chest...");
}

static void LevelChest_Draw(int client, const char[] text)
{
	char line[LEVELCHEST_LINE];
	Titan_WrapText(text, line, sizeof(line));
	Panel panel = new Panel();
	Titan_PanelTitle(panel, s_LevelChest[client].title);
	panel.DrawText(s_LevelChest[client].body);
	panel.DrawText(" ");
	panel.DrawText(line);
	panel.DrawText(" ");
	panel.CurrentKey = TITAN_MENU_KEY_EXIT;
	panel.DrawItem("Continue", ITEMDRAW_CONTROL);
	// Set after Send: the panel it replaces is cancelled inside Send and clears it.
	bool sent = panel.Send(client, LevelChest_PanelHandler, MENU_TIME_FOREVER);
	s_LevelChest[client].onScreen = sent;
	delete panel;
}

public int LevelChest_PanelHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action == MenuAction_Select || action == MenuAction_Cancel)
	{
		s_LevelChest[client].onScreen = false;
	}
	return 0;
}

static Action Timer_LevelChestSlow(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || s_hLevelChestSlow[client] != timer)
	{
		return Plugin_Stop;
	}
	s_hLevelChestSlow[client] = null;
	LogMessage("[level-reward] %L level %d: no result of the chest after %.0f seconds", client, s_LevelChest[client].level,
		LEVELCHEST_SLOW);
	if (s_LevelChest[client].onScreen)
	{
		LevelChest_Draw(client, "This takes longer than usual. You will see what you got here or in chat.");
	}
	return Plugin_Stop;
}

/** The server's word about chests or Pet Eggs that opened by themselves, or did not. */
void LevelChest_OnOpened(int client, JSONObject data)
{
	if (!Economy_IsHuman(client))
	{
		return;
	}
	JSONObject opened = view_as<JSONObject>(data.Get("opened"));
	bool shown = opened != null && LevelChest_Result(client, opened, data);
	bool told = opened != null && LevelChest_TellAll(client, opened, shown);
	delete opened;
	if (!shown && !told)
	{
		Boosts_OnWelcome(client, data); // it stayed closed: for the player alone
	}
}

/**
 * The line of an opening by hand for everyone on the server, the player too unless
 * the level-up panel shows it (`shown`). False: nothing opened.
 */
static bool LevelChest_TellAll(int client, JSONObject opened, bool shown)
{
	char kind[16], from[72], name[LEVELCHEST_NAME], quality[32];
	opened.GetString("kind", kind, sizeof(kind));
	JSONArray items = view_as<JSONArray>(opened.Get("items"));
	bool found = opened.GetInt("count") > 0
		&& LevelChest_Item(items, 0, from, sizeof(from), name, sizeof(name), quality, sizeof(quality)) > 0 && name[0] != '\0';
	delete items;
	if (!found)
	{
		return false;
	}

	char who[TITAN_CHAT_NAME_BYTES], color[8], rest[32];
	TitanChat_StyledName(client, who, sizeof(who), "\x01");
	Display_RarityColor(quality, color, sizeof(color));
	int more = opened.GetInt("more");
	if (more > 0)
	{
		FormatEx(rest, sizeof(rest), " and %d more", more);
	}
	char verb[12];
	strcopy(verb, sizeof(verb), StrEqual(kind, "eggs") ? "hatched" : "unboxed");
	int readers;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Economy_IsHuman(i) && (i == client ? !shown : g_bItemNotify[i]))
		{
			Titan_PrintNamed(i, "\x01%s has %s: \x07%s%s\x07FFFFFF%s", who, verb, color, name, rest);
			readers++;
		}
	}
	LogMessage("[auto-open] %L has %s: %s (%s)%s, in the chat of %d player%s%s", client, verb, name, quality, rest, readers,
		readers == 1 ? "" : "s", shown ? " and in the level-up panel" : "");
	return true;
}

/** Shows the result where the player waits for it. False: the player still needs the chat line. */
static bool LevelChest_Result(int client, JSONObject opened, JSONObject data)
{
	char kind[16], from[72], name[LEVELCHEST_NAME], quality[32];
	opened.GetString("kind", kind, sizeof(kind));
	int count = opened.GetInt("count");
	JSONArray items = view_as<JSONArray>(opened.Get("items"));
	if (StrEqual(kind, "eggs"))
	{
		if (count == 1 && LevelChest_Item(items, 0, from, sizeof(from), name, sizeof(name), quality, sizeof(quality)) > 0)
		{
			PrintHintText(client, "Your Pet Egg hatched: %s (%s)", name, quality); // after "It hatches by itself."
		}
		delete items;
		return false;
	}

	int level = s_LevelChest[client].level;
	if (level == 0)
	{
		delete items;
		return false;
	}
	char line[LEVELCHEST_LINE];
	if (count < 1)
	{
		delete items;
		LogMessage("[level-reward] %L level %d: the chest did not open", client, level);
		data.GetString("text", line, sizeof(line));
		TitanAPI_SanitizeRemoteText(line, sizeof(line));
		return LevelChest_End(client, line);
	}

	int mine, given; // chests of the kinds this level-up gave, and their items; the first one found has the best
	char best[LEVELCHEST_LINE - 24];
	for (int i = 0; items != null && i < items.Length; i++)
	{
		int got;
		int qty = LevelChest_Item(items, i, from, sizeof(from), name, sizeof(name), quality, sizeof(quality), got);
		char key[76];
		FormatEx(key, sizeof(key), "|%s|", from);
		if (qty < 1 || StrContains(s_LevelChest[client].names, key) == -1)
		{
			continue;
		}
		LogMessage("[level-reward] %L level %d: %s gave %s (%s)%s", client, level, from, name, quality, got > 1 ? " as the best item" : "");
		if (mine == 0)
		{
			FormatEx(best, sizeof(best), "%s: %s (%s)", from, name, quality);
		}
		mine += qty;
		given += got;
	}
	delete items;
	if (mine == 0)
	{
		return false; // other chests: the ones of the level-up come next
	}
	if (given > 1)
	{
		FormatEx(line, sizeof(line), "%s\nand %d more item%s", best, given - 1, given > 2 ? "s" : "");
	}
	else
	{
		strcopy(line, sizeof(line), best);
	}
	// Chests from elsewhere in the same result are not in the panel: then the player reads the chat line too.
	return LevelChest_End(client, line) && mine >= count;
}

/** Nothing is awaited any more. Whether the panel was still up and now shows `line`. */
static bool LevelChest_End(int client, const char[] line)
{
	bool onScreen = s_LevelChest[client].onScreen;
	if (onScreen)
	{
		LevelChest_Draw(client, line);
	}
	LevelChest_Reset(client);
	return onScreen;
}

/** One entry of `opened.items`, ready to show. Returns how many chests it stands for, 0 = not there. */
static int LevelChest_Item(JSONArray items, int i, char[] from, int fromLen, char[] name, int nameLen, char[] quality, int qualityLen, int &given = 0)
{
	if (items == null || i >= items.Length)
	{
		return 0;
	}
	JSONObject entry = view_as<JSONObject>(items.Get(i));
	entry.GetString("from", from, fromLen);
	entry.GetString("name", name, nameLen);
	entry.GetString("quality", quality, qualityLen);
	int qty = entry.GetInt("qty");
	given = entry.GetInt("given");
	delete entry;
	TitanAPI_SanitizeRemoteText(from, fromLen);
	TitanAPI_SanitizeRemoteText(name, nameLen);
	TitanAPI_SanitizeRemoteText(quality, qualityLen);
	return qty;
}
