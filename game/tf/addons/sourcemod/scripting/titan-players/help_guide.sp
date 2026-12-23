// titan-players: !help on the shared menu look (include/titan/menu.inc, #906).
// The hub has seven entries (#1562): Start here, This server, Upgrades and
// loadout, Earn and spend, Play with friends, Something's wrong and All
// commands. Each opens one screen with 8 Back and 0 Close. Their words, and
// which line belongs to which mode, are in help_text.sp.
//
// Start here also opens by itself, once per player, on their first ever join
// (discord.sp decides when: HelpGuide_FirstJoin).
//
// All commands lists Help_KeyAt (help_pure.sp) with the description each
// command registered: the text the docs' command list is generated from
// (scripts/game/docs-gen.ts), so the menu and /docs/commands say the same.
// A command no loaded plugin registers is left out (no dead entries).

#include <titan/menu>
#include <titan/modes>

/** Start here closes by itself after this long when it opened by itself. */
#define HELP_AUTO_SECONDS 60
/** titan-modes and the mods settle after the map's configs: then the log line. */
#define HELP_READY_DELAY 10.0

static int s_HelpPage[MAXPLAYERS + 1];
/** What keys 1-7 of the page on screen do (HelpGuide_Run). */
static char s_HelpAction[MAXPLAYERS + 1][TITAN_MENU_PAGE_ITEMS][HELP_ACTION_LEN];
static int s_HelpActions[MAXPLAYERS + 1];

/** Log line per map: help is loaded, and for which mode it writes. */
void HelpGuide_OnMapStart()
{
	CreateTimer(HELP_READY_DELAY, Timer_HelpReady, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_HelpReady(Handle timer)
{
	char id[32], mod[HELP_MOD_LEN];
	Help_ModeId(HelpGuide_Mode(mod, sizeof(mod)), id, sizeof(id));
	LogMessage("help: Start here ready, mode \"%s\"%s%s, %d entries (titan-players %s)", id, mod[0] != '\0' ? ", weapons " : "", mod, HELP_PAGES, TITAN_VERSION);
	return Plugin_Stop;
}

/** The words that fit this server, and the tag of the stat mod that runs ("" for none). */
static int HelpGuide_Mode(char[] mod, int modLen)
{
	char id[64];
	if (GetFeatureStatus(FeatureType_Native, "TitanMode_GetId") == FeatureStatus_Available)
	{
		TitanMode_GetId(id, sizeof(id));
	}
	Help_ActiveMod(mod, modLen);
	return Help_Mode(id, GameRules_GetProp("m_bPlayingMannVsMachine") != 0, mod);
}

/** The hub: seven entries, each with a line on what is there. Back opens !today. */
void Help_Show(int client)
{
	if (!Players_IsHuman(client))
	{
		return;
	}
	Menu menu = new Menu(Menu_HelpHub, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	TitanMenu_SetTitle(menu, "Help");
	char info[4], name[HELP_LABEL_LEN], note[HELP_LABEL_LEN], line[HELP_LABEL_LEN * 2 + 4];
	for (int i = 0; i < HELP_PAGES; i++)
	{
		IntToString(i, info, sizeof(info));
		Help_PageText(i, name, sizeof(name), note, sizeof(note));
		Format(line, sizeof(line), "%s\n   %s", name, note);
		menu.AddItem(info, line);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_HelpHub(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[4];
			menu.GetItem(item, info, sizeof(info));
			HelpGuide_Page(client, StringToInt(info));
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

/** Page `page` (HelpPage_*), open until the player closes it or for `seconds`. */
void HelpGuide_Page(int client, int page, int seconds = MENU_TIME_FOREVER)
{
	if (!Players_IsHuman(client) || page < 0 || page >= HELP_PAGES)
	{
		return;
	}
	char name[HELP_LABEL_LEN], note[HELP_LABEL_LEN], path[64], mod[HELP_MOD_LEN];
	Help_PageText(page, name, sizeof(name), note, sizeof(note));
	Format(path, sizeof(path), "Help -> %s", name);
	Panel panel = TitanMenu_Page(path);
	s_HelpPage[client] = page;
	s_HelpActions[client] = 0;
	int mode = HelpGuide_Mode(mod, sizeof(mod));
	switch (page)
	{
		case HelpPage_Start: HelpGuide_Start(client, panel, mode, mod);
		case HelpPage_Server: HelpGuide_Server(panel, mode, mod);
		case HelpPage_Upgrades: HelpGuide_Upgrades(panel, mode);
		case HelpPage_Earn: HelpGuide_Earn(client, panel);
		case HelpPage_Commands: HelpGuide_Commands(client, panel);
	}
	HelpGuide_Items(client, panel, page, mode, mod);
	// TitanMenu_PageEnd with this guide's words: "All help" on the first screen a player sees, and Close.
	panel.DrawText(" ");
	panel.CurrentKey = TITAN_MENU_KEY_BACK;
	panel.DrawItem(page == HelpPage_Start ? "All help" : "Back", ITEMDRAW_CONTROL);
	panel.CurrentKey = TITAN_MENU_KEY_EXIT;
	panel.DrawItem("Close", ITEMDRAW_CONTROL);
	panel.Send(client, Panel_HelpGuide, seconds);
	delete panel;
}

/** Draw item `label` (the next key, 1-7) that runs `action` when picked; false when its command is not on this server. */
static bool HelpGuide_Item(int client, Panel panel, const char[] label, const char[] action)
{
	int n = s_HelpActions[client];
	char command[HELP_ACTION_LEN];
	Help_ActionCommand(action, command, sizeof(command));
	if (n >= TITAN_MENU_PAGE_ITEMS || (command[0] != '\0' && !CommandExists(command)))
	{
		return false;
	}
	strcopy(s_HelpAction[client][n], HELP_ACTION_LEN, action);
	s_HelpActions[client] = n + 1;
	panel.DrawItem(label);
	return true;
}

/** The numbered lines of a page, from the table in help_text.sp. */
static void HelpGuide_Items(int client, Panel panel, int page, int mode, const char[] mod)
{
	char text[HELP_LABEL_LEN], label[HELP_LABEL_LEN], action[HELP_ACTION_LEN], url[HELP_LINE_LEN];
	for (int i = 0; i < Help_ItemCount(); i++)
	{
		if (!Help_ItemAt(i, page, Help_IsMvm(mode), mod[0] != '\0', text, sizeof(text), action, sizeof(action)))
		{
			continue;
		}
		if (StrEqual(action, "discord"))
		{
			Discord_GetUrl(url, sizeof(url));
			if (url[0] == '\0')
			{
				continue;
			}
		}
		if (StrEqual(action, "convert"))
		{
			Format(label, sizeof(label), text, Setting_Get(client, "autoConvert", 0) != 0 ? "on" : "off");
		}
		else if (StrEqual(action, "run:sm_autoupgrade"))
		{
			Format(label, sizeof(label), text, HelpGuide_AutoBuy(client) ? "on" : "off");
		}
		else if (StrContains(text, "%s") != -1)
		{
			Format(label, sizeof(label), text, mod);
		}
		else
		{
			strcopy(label, sizeof(label), text);
		}
		HelpGuide_Item(client, panel, label, action);
	}
}

/** MvM auto-upgrade is on unless the player turned it off (titan-mvm/autoupgrade.sp). */
static bool HelpGuide_AutoBuy(int client)
{
	return Setting_Get(client, "mvmAutoUpgrade", 1) != 0;
}

/* ---------------------------- text of the pages ---------------------------- */

static void HelpGuide_ModeText(Panel panel, int mode, const char[] mod)
{
	char gamemode[128], name[64], lines[HELP_MODE_LINES][HELP_LINE_LEN];
	TitanMode_ReadGamemode(gamemode, sizeof(gamemode));
	Help_PlainName(gamemode, name, sizeof(name));
	int count = Help_ModeLines(mode, name, mod, lines, sizeof(lines[]));
	for (int i = 0; i < count; i++)
	{
		panel.DrawText(lines[i]);
	}
}

static void HelpGuide_Start(int client, Panel panel, int mode, const char[] mod)
{
	HelpGuide_ModeText(panel, mode, mod);
	panel.DrawText(" ");
	panel.DrawText(HELP_START_TITLE);
	char label[HELP_LABEL_LEN], note[HELP_LINE_LEN], action[HELP_ACTION_LEN];
	for (int i = 0; i < HELP_STEPS; i++)
	{
		Help_StepText(Help_Step(mode, i), HelpGuide_AutoBuy(client), label, sizeof(label), note, sizeof(note), action, sizeof(action));
		if (HelpGuide_Item(client, panel, label, action))
		{
			Format(note, sizeof(note), "   %s", note);
			panel.DrawText(note);
		}
	}
	panel.DrawText(" ");
	// Fast mode readies everyone up by itself (titan-mvm/fast.sp).
	ConVar fast = FindConVar("titan_mvm_fast");
	if (Help_HasReadyLine(mode, fast != null && fast.BoolValue))
	{
		panel.DrawText(HELP_START_READY);
	}
	panel.DrawText(HELP_START_KEEP_1);
	panel.DrawText(HELP_START_KEEP_2);
}

static void HelpGuide_Server(Panel panel, int mode, const char[] mod)
{
	HelpGuide_ModeText(panel, mode, mod);
	char map[PLATFORM_MAX_PATH], line[HELP_LINE_LEN];
	GetCurrentMap(map, sizeof(map));
	GetMapDisplayName(map, map, sizeof(map));
	int players = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Players_IsHuman(i))
		{
			players++;
		}
	}
	Format(line, sizeof(line), "Map: %.48s. Players: %d of %d.", map, players, GetMaxHumanPlayers());
	panel.DrawText(line);
	panel.DrawText(" ");
}

static void HelpGuide_Upgrades(Panel panel, int mode)
{
	char first[HELP_LINE_LEN], second[HELP_LINE_LEN];
	Help_UpgradesText(Help_IsMvm(mode), first, second, sizeof(first));
	panel.DrawText(first);
	panel.DrawText(second);
	panel.DrawText(" ");
}

static void HelpGuide_Earn(int client, Panel panel)
{
	if (g_Player[client].loaded)
	{
		char credits[32], gems[16], first[HELP_LINE_LEN], wallet[HELP_LINE_LEN];
		Titan_FormatBalance(g_Player[client].credits, credits, sizeof(credits));
		Titan_FormatNumber(g_Player[client].gems, gems, sizeof(gems));
		Help_EarnText(g_Player[client].level, credits, gems, first, wallet, sizeof(first));
		panel.DrawText(first);
		panel.DrawText(HELP_EARN_LEVEL_2);
		panel.DrawText(wallet);
	}
	panel.DrawText(HELP_EARN_CREDITS_1);
	panel.DrawText(HELP_EARN_CREDITS_2);
	panel.DrawText(" ");
}

static void HelpGuide_Commands(int client, Panel panel)
{
	panel.DrawText("Type one in chat, or pick it here.");
	panel.DrawText(" ");
	// One pass over every command the plugins registered: the description of each key command.
	char descriptions[TITAN_MENU_PAGE_ITEMS][96];
	bool found[TITAN_MENU_PAGE_ITEMS];
	char name[64];
	CommandIterator it = new CommandIterator();
	while (it.Next())
	{
		it.GetName(name, sizeof(name));
		int index = Help_KeyIndex(name);
		if (index >= 0 && index < TITAN_MENU_PAGE_ITEMS && !found[index])
		{
			it.GetDescription(descriptions[index], sizeof(descriptions[]));
			found[index] = true;
		}
	}
	delete it;
	char line[128], action[HELP_ACTION_LEN];
	for (int i = 0; i < Help_KeyCount() && i < TITAN_MENU_PAGE_ITEMS; i++)
	{
		if (!found[i])
		{
			continue;
		}
		Help_KeyAt(i, name, sizeof(name));
		Help_KeyLine(name, descriptions[i], line, sizeof(line));
		Format(action, sizeof(action), "cmd:%s", name);
		HelpGuide_Item(client, panel, line, action);
	}
}

/* --------------------------------- actions --------------------------------- */

public int Panel_HelpGuide(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Players_IsHuman(client))
	{
		return 0;
	}
	if (key == TITAN_MENU_KEY_BACK)
	{
		Help_Show(client);
	}
	else if (key >= 1 && key <= s_HelpActions[client])
	{
		HelpGuide_Run(client, s_HelpAction[client][key - 1], s_HelpPage[client]);
	}
	return 0; // 0 Close
}

/**
 * Run a page item: "cmd:<command>" opens that command's own menu, "run:<command>" answers in chat
 * or on a web page and keeps this page, "site:<path>" opens a titan.tf page, the rest are below.
 */
static void HelpGuide_Run(int client, const char[] action, int page)
{
	if (strncmp(action, "cmd:", 4) == 0)
	{
		FakeClientCommand(client, action[4]);
		return;
	}
	if (StrEqual(action, "maps"))
	{
		Help_ShowMaps(client, 0);
		return;
	}
	if (StrEqual(action, "profile"))
	{
		Profile_Show(client, client);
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
		FakeClientCommand(client, action[4]);
	}
	else if (strncmp(action, "site:", 5) == 0)
	{
		Motd_OpenSite(client, action[5]);
	}
	else if (StrEqual(action, "report"))
	{
		Motd_OpenSite(client, "/support/report");
	}
	else if (StrEqual(action, "discord"))
	{
		char url[HELP_LINE_LEN];
		Discord_GetUrl(url, sizeof(url));
		Motd_OpenUrl(client, url);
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

/** Start here for a player's first ever join (discord.sp calls it once, when nothing else is on screen). */
void HelpGuide_FirstJoin(int client)
{
	HelpGuide_Page(client, HelpPage_Start, HELP_AUTO_SECONDS);
	PrintToChat(client, "%s Need this again? Press Y, type %s!help%s, Enter.", CHAT_TAG, C_BLUE, C_WHITE);
	char id[32], mod[HELP_MOD_LEN];
	Help_ModeId(HelpGuide_Mode(mod, sizeof(mod)), id, sizeof(id));
	LogMessage("help: Start here opened for %L on a first join, mode \"%s\"", client, id);
}
