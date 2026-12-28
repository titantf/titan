// titan-players: what the numbered lines of !help do (help_guide.sp draws them,
// help_text.sp and help_pure.sp say which action each line has; #1562, #1192).

/** Run a command as if the player typed it in chat: some (!raids) answer in the console otherwise. */
static void HelpGuide_Type(int client, const char[] command)
{
	ReplySource before = SetCmdReplySource(SM_REPLY_TO_CHAT);
	FakeClientCommand(client, "%s", command);
	SetCmdReplySource(before);
}

/**
 * Run a page item: "cmd:<command>" opens that command's own menu, "run:<command>" answers in chat
 * or on a web page and keeps this page, "site:<path>" opens a titan.tf page, "docs:<path>" a page
 * of the docs, the rest are below. A web page's link goes to chat too (HelpGuide_Link).
 */
void HelpGuide_Run(int client, const char[] action, int page)
{
	if (StrEqual(action, "cmd:sm_commands"))
	{
		// Not as typed in chat, that would search for these words: Back there comes back here.
		FakeClientCommand(client, "sm_commands from:sm_help");
		return;
	}
	if (strncmp(action, "cmd:", 4) == 0)
	{
		HelpGuide_Type(client, action[4]);
		return;
	}
	if (StrEqual(action, "maps"))
	{
		Help_ShowMaps(client, 0);
		return;
	}
	if (StrEqual(action, "profile"))
	{
		Profile_Show(client, client, ProfileFrom_Help);
		return;
	}
	if (StrEqual(action, "stuck") && HelpGuide_Unstick(client))
	{
		return; // the class menu may be next
	}
	if (StrEqual(action, "report") && CommandExists("sm_calladmin"))
	{
		FakeClientCommand(client, "sm_calladmin");
		return;
	}
	if (strncmp(action, "run:", 4) == 0)
	{
		HelpGuide_Type(client, action[4]);
	}
	else if (strncmp(action, "site:", 5) == 0)
	{
		HelpGuide_OpenSite(client, action[5]);
	}
	else if (strncmp(action, "docs:", 5) == 0)
	{
		char url[HELP_LINE_LEN];
		Motd_SiteUrl(action[5], url, sizeof(url));
		Motd_OpenUrl(client, url);
		HelpGuide_Link(client, url);
	}
	else if (StrEqual(action, "report"))
	{
		HelpGuide_OpenSite(client, "/support/report");
	}
	else if (StrEqual(action, "discord"))
	{
		char url[HELP_LINE_LEN];
		Discord_GetUrl(url, sizeof(url));
		Motd_OpenUrl(client, url);
		HelpGuide_Link(client, url);
	}
	else if (StrEqual(action, "convert"))
	{
		Setting_Set(client, "autoConvert", Setting_Get(client, "autoConvert", 0) != 0 ? 0 : 1);
	}
	else if (StrEqual(action, "pages"))
	{
		QueryClientConVar(client, "cl_disablehtmlmotd", HelpGuide_OnPagesQueried, GetClientUserId(client));
	}
	else if (StrEqual(action, "close"))
	{
		Titan_CloseMOTD(client);
	}
	else if (StrEqual(action, "credit"))
	{
		char mod[HELP_MOD_LEN], line[HELP_CREDIT_LEN];
		if (Help_ActiveMod(mod, sizeof(mod)) && Help_ModCredit(mod, line, sizeof(line)))
		{
			PrintToChat(client, "\x01%s%s", C_WHITE, line);
		}
	}
	HelpGuide_Page(client, page);
}

static void HelpGuide_OpenSite(int client, const char[] path)
{
	char url[HELP_LINE_LEN];
	Motd_OpenSite(client, path);
	Motd_SiteUrl(path, url, sizeof(url));
	HelpGuide_Link(client, url);
}

/** The link in chat, for players whose game has web pages turned off. */
static void HelpGuide_Link(int client, const char[] url)
{
	PrintToChat(client, "%s %s%s", CHAT_TAG, C_BLUE, url);
}

/** Puts a player who only watches on a team. False (and a line in chat) when there is nothing to do. */
static bool HelpGuide_Unstick(int client)
{
	bool watching = GetClientTeam(client) <= view_as<int>(TFTeam_Spectator);
	if (!watching && IsPlayerAlive(client))
	{
		PrintToChat(client, "%s You are in the game already. Can't move? Open the console and type: %skill", CHAT_TAG, C_BLUE);
		return false;
	}
	if (CommandExists("sm_red"))
	{
		FakeClientCommand(client, "sm_red");
		return true;
	}
	if (!watching)
	{
		PrintToChat(client, "%s You are on a team. You come back at the next respawn, or when the next round starts.", CHAT_TAG);
		return false;
	}
	FakeClientCommand(client, "autoteam");
	return true;
}

/** "In-game pages stay blank": TF2 has a switch that turns them off. */
public void HelpGuide_OnPagesQueried(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue, any userId)
{
	if (GetClientOfUserId(userId) != client || !Players_IsHuman(client))
	{
		return;
	}
	if (result == ConVarQuery_Okay && StringToInt(cvarValue) != 0)
	{
		PrintToChat(client, "%s Your game has these pages turned off. Open the console and type: %scl_disablehtmlmotd 0", CHAT_TAG, C_BLUE);
		return;
	}
	PrintToChat(client, "%s Your game shows these pages. If one stays blank, close it and open it again, or go to %stitan.tf%s in your browser.", CHAT_TAG, C_BLUE, C_WHITE);
}

/** MvM auto-upgrade is on unless the player turned it off (titan-mvm/autoupgrade.sp). It buys for RED only. */
bool HelpGuide_AutoBuy(int client)
{
	return !Titan_HumansOnBlu() && Setting_Get(client, "mvmAutoUpgrade", 1) != 0;
}

/** Whether a command of All commands does something on this map (help_pure.sp, Help_CommandFits). */
bool HelpGuide_Fits(int section, const char[] command)
{
	char mod[HELP_MOD_LEN], map[PLATFORM_MAX_PATH];
	bool mvm = Help_IsMvm(HelpGuide_Mode(mod, sizeof(mod)));
	GetCurrentMap(map, sizeof(map));
	bool special = StrContains(map, "mvm_ma_", false) != -1 || StrContains(map, "mvm_adventure_of_30wave", false) != -1 || StrContains(map, "mvm_l6f", false) != -1;
	bool deathrun = strncmp(map, "dr_", 3, false) == 0 || strncmp(map, "vsh_dr_", 7, false) == 0;
	return Help_CommandFits(section, command, mvm, special, Players_ServerTypeContains("Zombie"), deathrun);
}
