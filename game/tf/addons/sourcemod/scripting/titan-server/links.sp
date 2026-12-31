// titan-server: commands for the guides (/docs) and for pages outside titan.tf,
// and small helper commands (legacy titan/command/motd.sp, main.sp,
// helper.sp). The pages of the website itself are in titan-players/pages.sp.

enum struct LinkCommand
{
	char url[128];
	char commands[160];   // space separated
	char help[64];
}

static LinkCommand g_Links[] =
{
	{ "https://discord.gg/VxPwYfXduh", "sm_ds sm_disc sm_discord", "Join our Discord." },
	{ "https://steamcommunity.com/groups/titantf", "sm_gr sm_group sm_steam sm_steamg sm_community", "Open the Steam group." },
	{ "/docs/getting-started/levels", "sm_tiers sm_ranks sm_levels", "Open the levels table." },
	{ "https://steamcommunity.com/sharedfiles/filedetails/?id=403586019", "sm_ma sm_mahelp", "Machine Attacks help." },
	{ "https://i.imgur.com/bNgTtuv.jpg", "sm_ad sm_ads", "How to mute ads." },
	{ "/docs/servers/game-modes#slender-fortress", "sm_slpacks", "Slender Fortress boss packs." }
};

StringMap g_LinkByCommand;

void Links_Init()
{
	g_LinkByCommand = new StringMap();
	char names[8][32];
	for (int i = 0; i < sizeof(g_Links); i++)
	{
		int count = ExplodeString(g_Links[i].commands, " ", names, sizeof(names), sizeof(names[]));
		for (int j = 0; j < count; j++)
		{
			g_LinkByCommand.SetValue(names[j], i);
			RegConsoleCmd(names[j], Command_Link, g_Links[i].help);
		}
	}

	RegConsoleCmd("sm_stuck", Command_JoinRed, "Join your team if you are stuck in spectator.");
	RegConsoleCmd("sm_joinblu", Command_JoinBlu, "How to join BLU, where the mode lets you.");
	RegConsoleCmd("sm_joinblue", Command_JoinBlu, "How to join BLU, where the mode lets you.");
	RegConsoleCmd("sm_bwr", Command_JoinBlu, "How to join BLU, where the mode lets you.");
	// sm_mc belongs to the titan-items Medic Cry shortcut (scripts/game/collisions.ts).
	// sm_hop / sm_servers / sm_serverhop open the server hop menu of titan-hop.
	RegConsoleCmd("sm_online", Command_Online, "Players online on every Titan server.");
}

public Action Command_Link(int client, int args)
{
	if (!Server_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char command[32];
	GetCmdArg(0, command, sizeof(command));
	Titan_StringToLower(command);
	int index;
	if (!g_LinkByCommand.GetValue(command, index))
	{
		return Plugin_Handled;
	}
	Server_OpenWeb(client, g_Links[index].url);
	if (g_Links[index].url[0] != '/')
	{
		// The window shows nothing to players with web pages turned off; Titan's own pages print theirs (Titan_ShowSite).
		Titan_PrintToChat(client, "%s", g_Links[index].url);
	}
	if (StrEqual(g_Links[index].url, "https://steamcommunity.com/groups/titantf"))
	{
		PrintToChat(client, "\x07CCCCCCMembers of our Steam group can claim free gems every day at titan.tf/dailies. Thank you for your support <3");
	}
	return Plugin_Handled;
}

/** !stuck: the same steps as "I'm stuck" of !help (HelpGuide_Unstick in titan-players). */
public Action Command_JoinRed(int client, int args)
{
	if (!Server_IsHuman(client))
	{
		return Plugin_Handled;
	}
	bool watching = GetClientTeam(client) <= view_as<int>(TFTeam_Spectator);
	if (!watching && IsPlayerAlive(client))
	{
		Titan_PrintToChat(client, "You are in the game already. Can't move? Open the console and type: %skill", TITAN_COLOR_TAG);
	}
	else if (CommandExists("sm_red"))
	{
		FakeClientCommand(client, "sm_red");
	}
	else if (watching)
	{
		FakeClientCommand(client, "autoteam");
	}
	else
	{
		Titan_PrintToChat(client, "You are on a team. You come back at the next respawn, or when the next round starts.");
	}
	return Plugin_Handled;
}

public Action Command_JoinBlu(int client, int args)
{
	int side = Titan_AotSide();
	if (GameRules_GetProp("m_bPlayingMannVsMachine") != 0 && side != 0)
	{
		// Attack on Teufort: all players are on one side, and their vote (!side) changes it (#3560).
		bool blu = side == view_as<int>(TFTeam_Blue);
		ReplyToCommand(client, "%sAll players are on %s now. To vote for %s, type !side between waves.", TITAN_TAG_PLAIN,
			blu ? "BLU" : "RED", blu ? "RED" : "BLU");
		return Plugin_Handled;
	}
	if (GameRules_GetProp("m_bPlayingMannVsMachine") != 0)
	{
		ReplyToCommand(client, "%sIn MvM you defend on RED. BLU is the team of the robots, so you can't pick it.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	ReplyToCommand(client, "%sPress your change team key (. by default) to pick a team, where the mode lets you.", TITAN_TAG_PLAIN);
	return Plugin_Handled;
}

public Action Command_Online(int client, int args)
{
	if (!Server_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (g_bApi)
	{
		TitanAPI_Get("/stats/online", null, Links_OnOnline, GetClientUserId(client), 60, 0, 60);
	}
	else
	{
		Links_NoCount(client);
	}
	return Plugin_Handled;
}

public void Links_OnOnline(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !IsClientInGame(client))
	{
		return;
	}
	int players = httpStatus == 200 && body != null ? view_as<JSONObject>(body).GetInt("players") : 0;
	if (players <= 0)
	{
		Links_NoCount(client);
		return;
	}
	char count[16];
	Titan_FormatNumber(players, count, sizeof(count));
	Titan_PrintToChat(client, "Online in Titan: \x074BDEFF%s", count);
}

static void Links_NoCount(int client)
{
	Titan_PrintToChat(client, "The player count is not available right now. Try again later.");
}
