// titan-chat: chat prefix choice and preview (legacy titan/chat/prefix.sp).
// The !settings → Chat menu of titan-players runs `sm_chatprefix` /
// `sm_chatprefix short`; the choice is stored in the `chatPrefix` setting
// ("-1" off, "0" random, "1".."25"; legacy `leveltiers`).

static const char g_sPrefixNames[][] =
{
	"OFF", "Random", "Level Tier", "Level", "XP", "Rank", "National Rank", "Credits", "Gems", "Kills",
	"Assists", "Deaths", "Rounds Won", "Kill-Death Ratio", "Robot Kills", "Robot Assists", "Robot Deaths",
	"Robot Kill-Death Ratio", "2 Letter Country Code", "3 Letter Country Code", "YouTuber", "Twitch Streamer",
	"Titan+", "Staff", "Mod", "Admin", "Developer"
};

void Prefix_Init()
{
	RegConsoleCmd("sm_chatprefix", Command_ChatPrefix, "Cycle your chat prefix (\"short\" toggles short numbers)");
	RegConsoleCmd("sm_prefix", Command_ChatPrefix, "Cycle your chat prefix (\"short\" toggles short numbers)");
	RegConsoleCmd("sm_hidechat", Command_HideChat, "Hide other players' chat messages");
}

/** Legacy titan/chat/hidechat.sp: toggles the `hideChat` setting (applied by Say_Broadcast). */
public Action Command_HideChat(int client, int args)
{
	if (!Chat_IsHuman(client) || !g_bApi)
	{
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
	int index = prefix + 1;
	if (index < 0 || index >= sizeof(g_sPrefixNames))
	{
		index = 2;
	}
	strcopy(out, maxlen, g_sPrefixNames[index]);
}

public Action Command_ChatPrefix(int client, int args)
{
	if (!Chat_IsHuman(client) || !g_bApi)
	{
		return Plugin_Handled;
	}
	Cache_RefreshSettings(client);
	char arg[16];
	GetCmdArg(1, arg, sizeof(arg));
	if (StrEqual(arg, "short", false))
	{
		g_Cache[client].shortPrefix = !g_Cache[client].shortPrefix;
		TitanAPI_SetSetting(client, "shortChatPrefix", g_Cache[client].shortPrefix ? 1 : 0);
	}
	else
	{
		int prefix = g_Cache[client].prefix + 1;
		if (prefix > CHAT_PREFIX_MAX)
		{
			prefix = CHAT_PREFIX_OFF;
		}
		g_Cache[client].prefix = prefix;
		char value[8];
		IntToString(prefix, value, sizeof(value));
		TitanAPI_SetSettingString(client, "chatPrefix", value);
		if (prefix >= 0)
		{
			TitanAPI_SetSetting(client, "levelTiers", prefix);
		}
	}
	Prefix_Preview(client);
	return Plugin_Handled;
}

/** "Your chat messages will look like this." + the special-tag explanation (legacy Client_UpdateChatPrefixMessage). */
void Prefix_Preview(int client)
{
	char name[CHAT_MAX_FORMATTED], label[32], color[16];
	Format_ChatName(client, name, sizeof(name));
	Prefix_Label(g_Cache[client].prefix, label, sizeof(label));
	if (g_Cache[client].chatDye[0] != '\0')
	{
		Format(color, sizeof(color), "\x07%s", g_Cache[client].chatDye);
	}
	else
	{
		strcopy(color, sizeof(color), C_WHITE);
	}
	PrintToChat(client, "\x01%s : %sYour chat messages will look like this. %s(%s)", name, color, C_GREY, label);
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
		case 21: Prefix_Special(client, CheckCommandAccess(client, "custom4_admin", ADMFLAG_CUSTOM4, false) || g_Cache[client].plus,
			"\x07EF4293Titan+", "you have an active Titan Plus subscription", "you have an active Titan Plus subscription");
		case 22: Prefix_Special(client, CheckCommandAccess(client, "generic_admin", ADMFLAG_GENERIC, false),
			"\x07CF7336Staff", "you are a member of the staff team", "you are a staff member");
		case 23: Prefix_Special(client, CheckCommandAccess(client, "custom1_admin", ADMFLAG_CUSTOM1, false),
			"\x0788dd3bMod", "you are a moderator", "you are a moderator");
		case 24: Prefix_Special(client,
			(CheckCommandAccess(client, "generic_admin", ADMFLAG_GENERIC, false) && !CheckCommandAccess(client, "custom1_admin", ADMFLAG_CUSTOM1, false))
				|| CheckCommandAccess(client, "root_admin", ADMFLAG_ROOT, false),
			"\x078a45eeAdmin", "you are an admin", "you are an admin");
		case 25: Prefix_Special(client, CheckCommandAccess(client, "root_admin", ADMFLAG_ROOT, false),
			"\x074bdeffDeveloper", "you are a developer", "you are a developer");
	}
}
