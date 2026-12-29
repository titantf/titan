// titan-chat: chat prefix choice and preview (legacy titan/chat/prefix.sp).
// `sm_chatprefix` opens a menu of the prefixes, `sm_chatprefix <name>` picks one
// and `sm_chatprefix short` toggles short numbers; the !settings → Chat menu of
// titan-players runs the first and the last (#1915). The choice is stored in the
// `chatPrefix` setting ("-1" off, "0" random, "1".."32"; legacy `leveltiers`).
// Names and who may pick them come from the shared settings list (titan/settings.inc); the chat
// line shows a special tag by the same rule (Format_PrefixAllowed, #729).

/** Longer than a frame: titan-players draws its !settings page again one frame after the command. */
#define PREFIX_MENU_DELAY 0.1

static char g_sPrefixTyped[MAXPLAYERS + 1][TITAN_SEARCH_LEN]; // what the open menu searches ("" = all prefixes)

void Prefix_Init()
{
	RegConsoleCmd("sm_chatprefix", Command_ChatPrefix, "Pick your chat prefix, or \"short\" for short numbers: sm_chatprefix [name or short]");
	RegConsoleCmd("sm_prefix", Command_ChatPrefix, "Pick your chat prefix, or \"short\" for short numbers: sm_chatprefix [name or short]");
	RegConsoleCmd("sm_hidechat", Command_HideChat, "Hide other players' chat messages");
}

/** Legacy titan/chat/hidechat.sp: toggles the `hideChat` setting (applied by Say_Broadcast). */
public Action Command_HideChat(int client, int args)
{
	if (!Chat_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (!g_bApi)
	{
		Chat_Reply(client, "Service temporarily unavailable.");
		return Plugin_Handled;
	}
	Cache_RefreshSettings(client);
	g_Cache[client].hideChat = !g_Cache[client].hideChat;
	TitanAPI_SetSetting(client, "hideChat", g_Cache[client].hideChat ? 1 : 0);
	Chat_Reply(client, g_Cache[client].hideChat ? "Now hiding chat messages." : "No longer hiding chat messages.");
	return Plugin_Handled;
}

/** Label of a prefix choice for menus ("[Level Tier] Chat Prefix"). */
stock void Prefix_Label(int prefix, char[] out, int maxlen)
{
	int def = TitanSettings_Find("chatPrefix");
	int row = TitanSettings_OptionRow(def, prefix);
	if (row == -1)
	{
		row = TitanSettings_OptionRow(def, CHAT_PREFIX_LEVEL_TIER);
	}
	strcopy(out, maxlen, g_TitanSettingOptions[row].label);
}

public Action Command_ChatPrefix(int client, int args)
{
	if (!Chat_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (!g_bApi)
	{
		Chat_Reply(client, "Service temporarily unavailable.");
		return Plugin_Handled;
	}
	Cache_RefreshSettings(client);
	char typed[TITAN_SEARCH_LEN];
	GetCmdArgString(typed, sizeof(typed));
	StripQuotes(typed);
	TrimString(typed);
	if (StrEqual(typed, "short", false))
	{
		g_Cache[client].shortPrefix = !g_Cache[client].shortPrefix;
		TitanAPI_SetSetting(client, "shortChatPrefix", g_Cache[client].shortPrefix ? 1 : 0);
		Prefix_Preview(client);
		return Plugin_Handled;
	}
	g_sPrefixTyped[client][0] = '\0';
	if (typed[0] != '\0')
	{
		int prefix;
		int count = Prefix_Search(client, typed, prefix);
		if (count == 1)
		{
			Prefix_Set(client, prefix);
			return Plugin_Handled;
		}
		if (count == 0)
		{
			Chat_Reply(client, "No chat prefix you can pick is called \"%s\".", typed);
		}
		else
		{
			strcopy(g_sPrefixTyped[client], sizeof(g_sPrefixTyped[]), typed);
		}
	}
	CreateTimer(PREFIX_MENU_DELAY, Timer_PrefixMenu, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

void Prefix_OnDisconnect(int client)
{
	g_sPrefixTyped[client][0] = '\0';
}

static void Prefix_Set(int client, int prefix)
{
	g_Cache[client].prefix = prefix;
	char value[8];
	IntToString(prefix, value, sizeof(value));
	TitanAPI_SetSettingString(client, "chatPrefix", value);
	if (prefix >= 0)
	{
		TitanAPI_SetSetting(client, "levelTiers", prefix);
	}
	Prefix_Preview(client);
}

/** How well the option in this row of g_TitanSettingOptions fits what was typed (TitanFit_*). */
static int Prefix_Fit(int row, const char[] typed)
{
	char names[64];
	strcopy(names, sizeof(names), g_TitanSettingOptions[row].label);
	if (g_TitanSettingOptions[row].value == CHAT_PREFIX_OFF)
	{
		StrCat(names, sizeof(names), "|off");
	}
	return TitanSearch_Fit(names, typed);
}

/** Counts the prefixes this player can pick that fit `typed`; `prefix` is the last one. The whole name is one hit. */
static int Prefix_Search(int client, const char[] typed, int &prefix)
{
	int def = TitanSettings_Find("chatPrefix");
	int first = g_TitanSettings[def].firstOption;
	int count = 0;
	for (int row = first; row < first + g_TitanSettings[def].optionCount; row++)
	{
		if (Prefix_Fit(row, typed) == TitanFit_None || !TitanSettings_MayPick(client, row))
		{
			continue;
		}
		prefix = g_TitanSettingOptions[row].value;
		if (StrEqual(g_TitanSettingOptions[row].label, typed, false))
		{
			return 1;
		}
		count++;
	}
	return count;
}

public Action Timer_PrefixMenu(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (Chat_IsHuman(client) && g_bApi)
	{
		Prefix_Menu(client, 0);
	}
	return Plugin_Stop;
}

/** The prefixes this player can pick, or the ones that fit g_sPrefixTyped with whole words first. */
static void Prefix_Menu(int client, int first)
{
	Menu menu = new Menu(Menu_Prefix);
	if (g_sPrefixTyped[client][0] == '\0')
	{
		TitanMenu_SetTitle(menu, "Chat Prefix");
		Prefix_AddRows(client, menu, TitanFit_None);
	}
	else
	{
		Titan_MenuTitle(menu, "Chat Prefix -> %s", g_sPrefixTyped[client]);
		Prefix_AddRows(client, menu, TitanFit_Word);
		Prefix_AddRows(client, menu, TitanFit_Inside);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

/** The prefixes that fit as `fit`; without a search none fits, so all are TitanFit_None. */
static void Prefix_AddRows(int client, Menu menu, int fit)
{
	int def = TitanSettings_Find("chatPrefix");
	int first = g_TitanSettings[def].firstOption;
	char info[8], label[64];
	for (int row = first; row < first + g_TitanSettings[def].optionCount; row++)
	{
		if (Prefix_Fit(row, g_sPrefixTyped[client]) != fit || !TitanSettings_MayPick(client, row))
		{
			continue;
		}
		bool picked = g_TitanSettingOptions[row].value == g_Cache[client].prefix;
		IntToString(g_TitanSettingOptions[row].value, info, sizeof(info));
		TitanMenu_Fit(label, sizeof(label), g_TitanSettingOptions[row].label, picked ? TITAN_MENU_WIDTH - 2 : TITAN_MENU_WIDTH);
		if (picked)
		{
			StrCat(label, sizeof(label), " ✓");
		}
		menu.AddItem(info, label, picked ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
}

public int Menu_Prefix(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select && g_bApi)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		Prefix_Set(client, StringToInt(info));
		Prefix_Menu(client, menu.Selection);
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		FakeClientCommand(client, "sm_settings chat"); // its row is on that page
	}
	return 0;
}

/** "Your chat messages will look like this." + the special-tag explanation (legacy Client_UpdateChatPrefixMessage). */
void Prefix_Preview(int client)
{
	char name[CHAT_MAX_FORMATTED], divider[48], label[32], color[16], line[CHAT_MAX_FORMATTED];
	Format_ChatName(client, name, sizeof(name), true);
	Say_Divider(client, divider, sizeof(divider));
	Prefix_Label(g_Cache[client].prefix, label, sizeof(label));
	if (g_Cache[client].chatDye[0] != '\0')
	{
		Format(color, sizeof(color), "\x07%s", g_Cache[client].chatDye);
	}
	else
	{
		strcopy(color, sizeof(color), C_WHITE);
	}
	bool rainbow = g_Cache[client].rainbowMessage;
	FormatEx(line, sizeof(line), "\x01%s%s%s%sYour chat messages will look like this.%s %s(%s)", name, divider, rainbow ? RAINBOW_OPEN_TEXT : "", color,
		rainbow ? RAINBOW_CLOSE_TEXT : "", C_GREY, label);
	// Titan_PrintNamed sends one message, so the colours must fit in one.
	Rainbow_Paint(line, TITAN_CHAT_LINE_BYTES);
	Titan_PrintNamed(client, "%s", line);
	Prefix_SpecialMessage(client);
}

static void Prefix_Special(int client, bool eligible, const char[] tag, const char[] requirement, const char[] reason)
{
	if (eligible)
	{
		PrintToChat(client, "\x01%sYou are eligible for this special tag as %s.", C_GREY, reason);
	}
	else
	{
		PrintToChat(client, "\x01%sThis is a special tag. It will appear as %s %sif %s.", C_GREY, tag, C_GREY, requirement);
	}
}

static void Prefix_SpecialMessage(int client)
{
	switch (g_Cache[client].prefix)
	{
		case 19: Prefix_Special(client, g_Cache[client].youtube[0] != '\0', "\x07FF0000YouTuber",
			"you are approved as a YouTube creator on titan.tf",
			"you have been approved as a creator on titan.tf");
		case 20: Prefix_Special(client, g_Cache[client].twitch[0] != '\0', "\x079147ffTwitch Streamer",
			"you are approved as a Twitch streamer on titan.tf",
			"you have been approved as a creator on titan.tf");
		case 21: Prefix_Special(client, Format_PrefixAllowed(client, 21),
			CHAT_PLUS_TAG, "you have an active Titan Plus subscription", "you have Titan Plus or are on the staff team");
		case 22: Prefix_Special(client, Format_PrefixAllowed(client, 22),
			"\x07CF7336Staff", "you are a member of the staff team", "you are a staff member");
		case 23: Prefix_Special(client, Format_PrefixAllowed(client, 23),
			"\x073A9C30Mod", "you are a moderator", "you are a moderator or higher");
		case 24: Prefix_Special(client, Format_PrefixAllowed(client, 24),
			"\x078a45eeAdmin", "you are an admin", "you are an admin or higher");
		case 25: Prefix_Special(client, Format_PrefixAllowed(client, 25),
			"\x074bdeffDeveloper", "you are a developer", "you are a developer");
		case 26: Prefix_Special(client, g_Cache[client].contributor,
			CHAT_CONTRIBUTOR_TAG, "you have contributed to titan.tf on GitHub",
			"you are a titan.tf contributor");
	}
}
