// titan-players: the commands of !help and the parts of it with a list of their
// own: the maps on this server, and !gems (gems and credits). The hub and its
// pages are in help_guide.sp, their words in help_text.sp (#1192, #1562).
//
// The old "More help" tree is gone (#1562): its price lists, gem numbers and
// gem boost list were out of date, the rest moved into the groups of !help.
//
// !gems keeps its sixteen old names: players still type them.
//
// The earnings switch writes the `autoConvert` setting: the reward kernel
// then pays new gems out as credits.

#include <titan/menu>

static ArrayList g_hMapList;
static int g_iMapSerial = -1;

void Help_Init()
{
	RegConsoleCmd("sm_h", Command_Help, "Open the help menu, or look up a command: sm_help [words]");
	RegConsoleCmd("sm_help", Command_Help, "Open the help menu, or look up a command: sm_help [words]");
	RegConsoleCmd("sm_helpmenu", Command_Help, "Open the help menu, or look up a command: sm_help [words]");
	static const char exchange[][] =
	{
		"sm_ex", "sm_exc", "sm_exchange", "sm_free", "sm_freehat", "sm_freehats", "sm_freeitem", "sm_freeitems",
		"sm_freeunu", "sm_freeunusual", "sm_freeunusuals", "sm_ge", "sm_gem", "sm_gems", "sm_gemsexchange", "sm_givemeall"
	};
	for (int i = 0; i < sizeof(exchange); i++)
	{
		RegConsoleCmd(exchange[i], Command_Exchange, "Gems and exchange information");
	}
	AddCommandListener(Listener_Help, "sm_help");
	g_hMapList = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
}

/** Admin Help has a sm_help too (a command list in the console): a player gets this menu only. */
public Action Listener_Help(int client, const char[] command, int args)
{
	if (!Players_IsHuman(client))
	{
		return Plugin_Continue;
	}
	Command_Help(client, args);
	return Plugin_Stop;
}

/** `!help` opens the menu; `!help <words>` looks the words up in the command list (!commands). */
public Action Command_Help(int client, int args)
{
	char words[TITAN_SEARCH_LEN];
	if (Players_IsHuman(client) && Lists_Typed(args, words, sizeof(words)) && CommandExists("sm_commands"))
	{
		// The words go into another command line: nothing in them may end it.
		ReplaceString(words, sizeof(words), ";", " ");
		ReplaceString(words, sizeof(words), "\"", " ");
		ReplaceString(words, sizeof(words), "\n", " ");
		ReplaceString(words, sizeof(words), "\r", " ");
		TrimString(words);
		if (words[0] != '\0')
		{
			FakeClientCommand(client, "sm_commands %s", words);
			return Plugin_Handled;
		}
	}
	Help_Show(client);
	return Plugin_Handled;
}

/** Mode tag ("x10" / "x1000") of the stat-multiplier mod running on this server. */
bool Help_ActiveMod(char[] mode, int maxlen)
{
	char cvarName[32];
	for (int i = 0; i < Help_ModCount(); i++)
	{
		Help_ModAt(i, mode, maxlen, cvarName, sizeof(cvarName));
		ConVar cv = FindConVar(cvarName);
		if (cv != null && cv.BoolValue)
		{
			return true;
		}
	}
	mode[0] = '\0';
	return false;
}

/* -------------------------------- exchange --------------------------------- */

public Action Command_Exchange(int client, int args)
{
	if (!Players_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char gems[16], credits[32], label[HELP_LABEL_LEN];
	Titan_FormatNumber(g_Player[client].gems, gems, sizeof(gems));
	Titan_FormatBalance(g_Player[client].credits, credits, sizeof(credits));
	Menu menu = new Menu(Menu_Exchange, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "Gems and credits\nYou have %s gems and %s in credits.\nYou get gems by playing. The bank turns\nthem into credits, our game money.", gems, credits);
	menu.AddItem("bank", "Sell gems for credits (website)");
	Format(label, sizeof(label), "Turn new gems into credits: %s", Setting_Get(client, "autoConvert", 0) != 0 ? "on" : "off");
	menu.AddItem("convert", label);
	if (CommandExists("sm_contracts"))
	{
		menu.AddItem("contracts", "Contracts: goals with rewards");
	}
	if (CommandExists("sm_challenges"))
	{
		menu.AddItem("campaign", "Campaign contracts");
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
	return Plugin_Handled;
}

public int Menu_Exchange(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[16];
			menu.GetItem(item, info, sizeof(info));
			if (StrEqual(info, "contracts")) FakeClientCommand(client, "sm_contracts");
			else if (StrEqual(info, "campaign")) FakeClientCommand(client, "sm_challenges");
			else
			{
				if (StrEqual(info, "bank"))
				{
					Motd_OpenSite(client, "/bank");
				}
				else
				{
					Setting_Set(client, "autoConvert", Setting_Get(client, "autoConvert", 0) != 0 ? 0 : 1);
				}
				Command_Exchange(client, 0);
			}
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				Today_Show(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

/* ------------------------------ map rotation ------------------------------- */

void Help_ShowMaps(int client, int position)
{
	ReadMapList(g_hMapList, g_iMapSerial, "default", MAPLIST_FLAG_CLEARARRAY | MAPLIST_FLAG_MAPSFOLDER);
	Menu menu = new Menu(Menu_HelpMaps, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	int count = g_hMapList.Length;
	Titan_MenuTitle(menu, "Help -> Maps on this server\n%d map%s", count, count == 1 ? "" : "s");
	char map[PLATFORM_MAX_PATH];
	for (int i = 0; i < count; i++)
	{
		g_hMapList.GetString(i, map, sizeof(map));
		menu.AddItem(map, map, ITEMDRAW_DISABLED);
	}
	if (count == 0)
	{
		menu.AddItem("", "No maps found.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, position, MENU_TIME_FOREVER);
}

public int Menu_HelpMaps(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			Help_ShowMaps(client, menu.Selection);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				HelpGuide_Page(client, HelpPage_Server);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}
