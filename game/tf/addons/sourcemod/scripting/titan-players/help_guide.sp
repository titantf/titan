// titan-players: !help on the shared menu look (include/titan/menu.inc, #906).
// The hub has seven entries (#1562): Start here, This server, Upgrades and
// loadout, Earn and spend, Play with friends, Something's wrong and All
// commands. Each opens one screen with 8 Back and 0 Close. Their words, and
// which line belongs to which mode, are in help_text.sp.
//
// Start here also opens by itself, once per player, on their first ever join
// (discord.sp decides when: HelpGuide_FirstJoin).
//
// All commands is a row of pages (#1192): Key, Play, Fun, Server, MvM, Titan+ and the
// full list, seven commands of help_pure.sp to a page, with 8 Back and 9 Next.
// Picking a command runs it. A command no loaded plugin registers is left out
// (no dead entries), so the number of pages follows what the server runs.
//
// Every `titan_help_ad_interval` seconds (180 by default, 0 = off) one chat
// line points to !help, for players who keep the chat tips on.

#include <titan/menu>
#include <titan/modes>

/** Start here closes by itself after this long when it opened by itself. */
#define HELP_AUTO_SECONDS 60
/** titan-modes and the mods settle after the map's configs: then the log line. */
#define HELP_READY_DELAY 10.0
/** Most commands one part of All commands can list. */
#define HELP_SECTION_MAX 32

static int s_HelpPage[MAXPLAYERS + 1];
/** Page of All commands, from 0. */
static int s_HelpCommands[MAXPLAYERS + 1];
/** What keys 1-7 of the page on screen do (HelpGuide_Run). */
static char s_HelpAction[MAXPLAYERS + 1][TITAN_MENU_PAGE_ITEMS][HELP_ACTION_LEN];
static int s_HelpActions[MAXPLAYERS + 1];

static ConVar g_cvHelpAdInterval;
static Handle g_hHelpAdTimer;

void HelpGuide_Init()
{
	g_cvHelpAdInterval = CreateConVar("titan_help_ad_interval", "180", "Seconds between the chat lines that point everyone to !help (0 = off)", _, true, 0.0);
	g_cvHelpAdInterval.AddChangeHook(HelpGuide_OnAdIntervalChanged);
	HelpGuide_StartAdTimer();
}

public void HelpGuide_OnAdIntervalChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	HelpGuide_StartAdTimer();
}

static void HelpGuide_StartAdTimer()
{
	if (g_hHelpAdTimer != null)
	{
		KillTimer(g_hHelpAdTimer);
		g_hHelpAdTimer = null;
	}
	float interval = g_cvHelpAdInterval.FloatValue;
	if (interval > 0.0)
	{
		g_hHelpAdTimer = CreateTimer(interval, Timer_HelpAd, _, TIMER_REPEAT);
	}
}

/** titan-chat's tips name Start here and the command list, so this line is about the rest. An Idle server has its own tip. */
public Action Timer_HelpAd(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Players_IsHuman(client) && !TitanNoPay_Is() && Setting_Get(client, "tips", 1) != 0)
		{
			PrintToChat(client, "%sQuestion or problem? Type %s!help", TITAN_PLAIN, C_BLUE);
		}
	}
	return Plugin_Continue;
}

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
int HelpGuide_Mode(char[] mod, int modLen)
{
	char id[64];
	if (GetFeatureStatus(FeatureType_Native, "TitanMode_GetId") == FeatureStatus_Available)
	{
		TitanMode_GetId(id, sizeof(id));
	}
	Help_ActiveMod(mod, modLen);
	return Help_Mode(id, GameRules_GetProp("m_bPlayingMannVsMachine") != 0, mod);
}

/** The hub: seven entries, one line each (#1704). Back opens !today. */
void Help_Show(int client)
{
	if (!Players_IsHuman(client))
	{
		return;
	}
	s_HelpCommands[client] = 0;
	Menu menu = new Menu(Menu_HelpHub, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	TitanMenu_SetTitle(menu, "Help");
	char info[4], name[HELP_LABEL_LEN], note[HELP_LABEL_LEN];
	for (int i = 0; i < HELP_PAGES; i++)
	{
		IntToString(i, info, sizeof(info));
		Help_PageText(i, name, sizeof(name), note, sizeof(note));
		menu.AddItem(info, name);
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
	if (page == HelpPage_Commands)
	{
		HelpGuide_Commands(client, s_HelpCommands[client]);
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
		case HelpPage_Upgrades: HelpGuide_Upgrades(client, panel, mode);
		case HelpPage_Earn: HelpGuide_Earn(client, panel);
		case HelpPage_Friends: HelpGuide_Friends(panel);
	}
	HelpGuide_Items(client, panel, page, mode, mod);
	HelpGuide_Send(client, panel, page == HelpPage_Start ? "All help" : "Back", false, seconds);
}

/** The page the player was on (Back from a profile). */
void HelpGuide_Reopen(int client)
{
	HelpGuide_Page(client, s_HelpPage[client]);
}

/** TitanMenu_PageEnd with this guide's words ("All help" on the first screen a player sees, and Close), then sends and deletes the panel. */
static void HelpGuide_Send(int client, Panel panel, const char[] back, bool next, int seconds)
{
	panel.DrawText(" ");
	panel.CurrentKey = TITAN_MENU_KEY_BACK;
	panel.DrawItem(back, ITEMDRAW_CONTROL);
	if (next)
	{
		panel.CurrentKey = TITAN_MENU_KEY_NEXT;
		panel.DrawItem("Next", ITEMDRAW_CONTROL);
	}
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
		if (Titan_HumansOnBlu() && (StrEqual(action, "run:sm_autoupgrade") || StrEqual(action, "cmd:sm_upgradeorder")))
		{
			continue; // auto-upgrade buys for RED only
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
	HelpFirst_Draw(client, panel);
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
	if (CommandExists("sm_servers"))
	{
		panel.DrawText(HELP_SERVER_HOP);
	}
	panel.DrawText(HELP_SERVER_SITE);
	panel.DrawText(" ");
}

static void HelpGuide_Friends(Panel panel)
{
	if (CommandExists("sm_dm"))
	{
		panel.DrawText(HELP_FRIENDS_DM_1);
		panel.DrawText(HELP_FRIENDS_DM_2);
		panel.DrawText(" ");
	}
	char url[HELP_LINE_LEN];
	Discord_GetUrl(url, sizeof(url));
	if (url[0] != '\0')
	{
		panel.DrawText(HELP_FRIENDS_DISCORD_1);
		panel.DrawText(HELP_FRIENDS_DISCORD_2);
		panel.DrawText(" ");
	}
}

static void HelpGuide_Upgrades(int client, Panel panel, int mode)
{
	char first[HELP_LINE_LEN], second[HELP_LINE_LEN];
	Help_UpgradesText(Help_IsMvm(mode), HelpGuide_AutoBuy(client), first, second, sizeof(first));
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

/** The commands of part `section` that this server has and this player may use, in menu order. */
static int HelpGuide_SectionItems(int client, int section, int items[HELP_SECTION_MAX])
{
	int count = 0;
	char action[HELP_ACTION_LEN], label[HELP_LABEL_LEN], command[HELP_ACTION_LEN];
	for (int i = 0; i < Help_CommandCount() && count < HELP_SECTION_MAX; i++)
	{
		if (Help_CommandAt(i, action, sizeof(action), label, sizeof(label)) != section)
		{
			continue;
		}
		Help_ActionCommand(action, command, sizeof(command));
		if (CommandExists(command) && CheckCommandAccess(client, command, 0) && HelpGuide_Fits(section, command))
		{
			items[count++] = i;
		}
	}
	return count;
}

/** Page `page` (from 0) of All commands: every part starts on its own page, one without commands here has none. */
static void HelpGuide_Commands(int client, int page)
{
	int items[HELP_SECTION_MAX];
	int pages = 0, section = -1, from = 0;
	for (int i = 0; i < HELP_SECTIONS; i++)
	{
		int size = 1; // the full list
		if (i != HELP_SECTION_ALL)
		{
			size = (HelpGuide_SectionItems(client, i, items) + TITAN_MENU_PAGE_ITEMS - 1) / TITAN_MENU_PAGE_ITEMS;
		}
		if (page >= pages && page < pages + size)
		{
			section = i;
			from = (page - pages) * TITAN_MENU_PAGE_ITEMS;
		}
		pages += size;
	}
	if (section == -1) // a plugin was unloaded meanwhile: the last page is always there
	{
		page = pages - 1;
		section = HELP_SECTION_ALL;
	}
	char name[HELP_LABEL_LEN], path[64];
	Help_SectionName(section, name, sizeof(name));
	Format(path, sizeof(path), "Help -> All commands: %s", name);
	Panel panel = TitanMenu_Page(path, page + 1, pages);
	s_HelpPage[client] = HelpPage_Commands;
	s_HelpCommands[client] = page;
	s_HelpActions[client] = 0;
	if (section == HELP_SECTION_ALL)
	{
		HelpGuide_FullList(client, panel);
	}
	else
	{
		if (section == HELP_SECTION_SERVER)
		{
			panel.DrawText(HELP_COMMANDS_SERVER);
			panel.DrawText(" ");
		}
		else if (section == HELP_SECTION_PLUS)
		{
			panel.DrawText(g_Player[client].plus ? HELP_COMMANDS_PLUS_MINE : HELP_COMMANDS_PLUS);
			panel.DrawText(" ");
		}
		char label[HELP_LABEL_LEN], action[HELP_ACTION_LEN];
		int count = HelpGuide_SectionItems(client, section, items);
		for (int i = from; i < count && i < from + TITAN_MENU_PAGE_ITEMS; i++)
		{
			Help_CommandAt(items[i], action, sizeof(action), label, sizeof(label));
			HelpGuide_Item(client, panel, label, action);
		}
	}
	HelpGuide_Send(client, panel, "Back", page + 1 < pages, MENU_TIME_FOREVER);
}

static void HelpGuide_FullList(int client, Panel panel)
{
	char site[HELP_LINE_LEN];
	Motd_SiteUrl("/docs/commands", site, sizeof(site));
	ReplaceString(site, sizeof(site), "https://", "");
	panel.DrawText(HELP_COMMANDS_ALL_1);
	panel.DrawText(HELP_COMMANDS_ALL_2);
	panel.DrawText(site);
	panel.DrawText(" ");
	HelpGuide_Item(client, panel, "Open the full list", "docs:/docs/commands");
	HelpGuide_Item(client, panel, "!commands: Look one up here", "cmd:sm_commands");
}

/* --------------------------------- actions --------------------------------- */

public int Panel_HelpGuide(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Players_IsHuman(client))
	{
		return 0;
	}
	bool commands = s_HelpPage[client] == HelpPage_Commands;
	if (key == TITAN_MENU_KEY_BACK)
	{
		if (commands && s_HelpCommands[client] > 0)
		{
			HelpGuide_Commands(client, s_HelpCommands[client] - 1);
			return 0;
		}
		Help_Show(client);
	}
	else if (key == TITAN_MENU_KEY_NEXT && commands)
	{
		HelpGuide_Commands(client, s_HelpCommands[client] + 1);
	}
	else if (key >= 1 && key <= s_HelpActions[client])
	{
		HelpGuide_Run(client, s_HelpAction[client][key - 1], s_HelpPage[client]);
	}
	return 0; // 0 Close
}

/** Start here for a player's first ever join (discord.sp calls it once, when nothing else is on screen). */
void HelpGuide_FirstJoin(int client)
{
	HelpGuide_Page(client, HelpPage_Start, HELP_AUTO_SECONDS);
	PrintToChat(client, "%sNeed this again? Press Y, type %s!help%s, Enter.", TITAN_PLAIN, C_BLUE, C_WHITE);
	char id[32], mod[HELP_MOD_LEN];
	Help_ModeId(HelpGuide_Mode(mod, sizeof(mod)), id, sizeof(id));
	LogMessage("help: Start here opened for %L on a first join, mode \"%s\"", client, id);
}
