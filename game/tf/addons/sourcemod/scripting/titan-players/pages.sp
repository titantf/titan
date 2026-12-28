// titan-players: every website page the game opens (titantf/titan#1852): its
// chat commands, address, name and group, in one table. The commands and the
// "Website pages" menu (!pages, and rows of !today and !settings) come from it.
// A new page is one row of g_SitePages. A row without commands is a page whose
// commands open an in-game menu: of player_menus.sp, which this menu opens too,
// or of another plugin. The rows that open the website say so (#1954).
//
// Pages open signed in (motd.sp, which also says the address in chat to a
// player who turned web pages off in TF2).
//
// scripts/game/docs-gen.ts reads the table for the command lists, and
// scripts/game/site-pages.test.ts checks that every address is a real page.

#include <titan/menu>
#include <titan/common/utc>

enum
{
	PageGroup_Season = 0, // no group of its own: these rows stand first in the menu
	PageGroup_Shop,
	PageGroup_Play,
	PageGroup_People,
	PageGroup_Help,
	PAGE_GROUPS
}

static const char g_sPageGroups[][] = { "Season", "Shop and items", "Play", "People", "Help" };

enum struct SitePage
{
	char commands[80]; // space separated, the one to show first; "" for none
	char path[40];
	char title[32];
	char help[80];
	int group;
	int from;          // in the menu from this day (month * 100 + day, UTC) ...
	int to;            // ... to this one; 0 and 0: all year. The command always works.
}

static SitePage g_SitePages[] =
{
	{ "", "/advent", "Advent calendar", "", PageGroup_Season, 1201, 1225 },
	{ "", "/secret-santa", "Secret Santa", "", PageGroup_Season, 1201, 123 },
	{ "", "/calendar", "Calendar", "", PageGroup_Season, 0, 0 },

	{ "", "/shop", "Item shop", "", PageGroup_Shop, 0, 0 },
	{ "", "/supply", "Supply Store", "", PageGroup_Shop, 0, 0 },
	{ "", "/bank", "Bank", "", PageGroup_Shop, 0, 0 },
	{ "", "/cart", "Shopping cart", "", PageGroup_Shop, 0, 0 },
	{ "", "/market", "Market", "", PageGroup_Shop, 0, 0 },
	{ "", "/outpost?kind=titan", "Trade posts", "", PageGroup_Shop, 0, 0 },
	{ "", "/inventory", "Inventory", "", PageGroup_Shop, 0, 0 },
	{ "", "/loadout", "Loadout", "", PageGroup_Shop, 0, 0 },
	{ "", "/inventory/cards", "Trading cards", "", PageGroup_Shop, 0, 0 },
	{ "", "/collection", "Collection", "", PageGroup_Shop, 0, 0 },
	{ "", "/gifts", "Gifts", "", PageGroup_Shop, 0, 0 },
	{ "", "/promotions", "Promo codes", "", PageGroup_Shop, 0, 0 },
	{ "", "/drops", "Recent drops", "", PageGroup_Shop, 0, 0 },
	{ "", "/blueprints", "Crafting", "", PageGroup_Shop, 0, 0 },
	{ "", "/plus", "Titan+", "", PageGroup_Shop, 0, 0 },

	{ "", "/dailies", "Daily tasks", "", PageGroup_Play, 0, 0 },
	{ "", "/battlepass", "Battle pass", "", PageGroup_Play, 0, 0 },
	{ "", "/win-run", "Win run", "", PageGroup_Play, 0, 0 },
	{ "", "/arcade/lottery", "Lottery", "", PageGroup_Play, 0, 0 },
	{ "", "/arcade/giveaways", "Giveaways", "", PageGroup_Play, 0, 0 },
	{ "", "/servers", "Servers", "", PageGroup_Play, 0, 0 },
	{ "", "/maps", "Maps", "", PageGroup_Play, 0, 0 },
	{ "sm_worldmap", "/worldmap", "World map", "See where our players come from.", PageGroup_Play, 0, 0 },
	{ "", "/leaderboards", "Leaderboards", "", PageGroup_Play, 0, 0 },

	{ "sm_guilds", "/guilds", "Guilds", "Open the guilds: find one or see yours.", PageGroup_People, 0, 0 },
	{ "sm_forum sm_forums", "/forum", "Forum", "Open the forum.", PageGroup_People, 0, 0 },
	{ "sm_workshop", "/workshop", "Workshop", "Open the workshop: items made by players.", PageGroup_People, 0, 0 },
	{ "", "/forum/votes", "Community votes", "", PageGroup_People, 0, 0 },
	{ "", "/workshop/balance", "Weapon votes", "", PageGroup_People, 0, 0 },
	{ "", "/referrals", "Invite friends", "", PageGroup_People, 0, 0 },
	{ "", "/u/<you>/achievements", "Achievements", "", PageGroup_People, 0, 0 },
	{ "", "/notifications", "Your inbox", "", PageGroup_People, 0, 0 },
	{ "", "/trading", "Trade offers", "", PageGroup_People, 0, 0 },

	{ "", "/rules", "Rules", "", PageGroup_Help, 0, 0 },
	{ "", "/commands", "All commands", "", PageGroup_Help, 0, 0 },
	{ "", "/support", "Contact staff", "", PageGroup_Help, 0, 0 },
	{ "sm_downloads sm_dl sm_download sm_launcher sm_pu sm_premium", "/downloads", "Downloads", "Open the downloads: Titan Launcher and more.", PageGroup_Help, 0, 0 },
	{ "sm_website sm_web", "/", "Home page", "Open the website.", PageGroup_Help, 0, 0 }
};

// Rows of the menu that open an in-game menu instead of the page: its address and
// the command. The command gets "from:sm_pages" and returns with "sm_pages back".
static const char g_sPageMenus[][][] =
{
	{ "/cart", "sm_cart" }, // titan-store
	{ "/trading", "sm_offers" }
};

static StringMap g_PageByCommand;
static bool g_bPagesFromSettings[MAXPLAYERS + 1]; // the menu was opened in !settings: Back goes there (#1915)
static int g_iPagesGroup[MAXPLAYERS + 1]; // the list and its page that a row with an in-game menu was picked on
static int g_iPagesRow[MAXPLAYERS + 1];

void Pages_Init()
{
	g_PageByCommand = new StringMap();
	char names[8][32];
	for (int i = 0; i < sizeof(g_SitePages); i++)
	{
		if (g_SitePages[i].commands[0] == '\0')
		{
			continue;
		}
		int count = ExplodeString(g_SitePages[i].commands, " ", names, sizeof(names), sizeof(names[]));
		for (int j = 0; j < count; j++)
		{
			g_PageByCommand.SetValue(names[j], i);
			RegConsoleCmd(names[j], Command_SitePage, g_SitePages[i].help);
		}
	}
	RegConsoleCmd("sm_pages", Command_Pages, "Open the list of website pages.");
}

public Action Command_SitePage(int client, int args)
{
	char command[32];
	GetCmdArg(0, command, sizeof(command));
	Titan_StringToLower(command);
	int page;
	if (!Players_IsHuman(client) || !g_PageByCommand.GetValue(command, page))
	{
		return Plugin_Handled;
	}
	if (Pages_IsArcade(page))
	{
		Action gate;
		if (!TitanArcade_Command(client, gate))
		{
			return gate;
		}
	}
	Pages_Open(client, page);
	return Plugin_Handled;
}

public Action Command_Pages(int client, int args)
{
	char arg[8];
	GetCmdArgString(arg, sizeof(arg));
	if (StrEqual(arg, "back") && Players_IsHuman(client) && g_iPagesGroup[client] != PageGroup_Season)
	{
		Pages_Back(client); // from a menu of g_sPageMenus
		return Plugin_Handled;
	}
	Pages_ShowFrom(client, false);
	return Plugin_Handled;
}

/** The list a menu was opened from, on the page where it was left (#4253). */
void Pages_Back(int client)
{
	Pages_ShowGroup(client, g_iPagesGroup[client], g_iPagesRow[client]);
}

/** Opens a page of the table. */
static void Pages_Open(int client, int page)
{
	Pages_OpenPath(client, g_SitePages[page].path);
}

/** Opens an address of the website. "<you>" in it is the player's own SteamID64. */
void Pages_OpenPath(int client, const char[] address)
{
	char path[64];
	strcopy(path, sizeof(path), address);
	if (StrContains(path, "<you>") != -1)
	{
		char steamId[32];
		if (!GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId)))
		{
			PrintToChat(client, "%s Steam has not confirmed your account yet. Try again in a moment.", CHAT_TAG);
			return;
		}
		ReplaceString(path, sizeof(path), "<you>", steamId);
	}
	Motd_OpenSite(client, path);
}

/** The row of g_sPageMenus of a page; -1 when it has none, or its plugin is not loaded. */
static int Pages_FindMenu(int page)
{
	for (int i = 0; i < sizeof(g_sPageMenus); i++)
	{
		if (StrEqual(g_sPageMenus[i][0], g_SitePages[page].path) && CommandExists(g_sPageMenus[i][1]))
		{
			return i;
		}
	}
	return -1;
}

/** Opens the in-game menu of a page; false when it has none. */
static bool Pages_OpenMenu(int client, int page, int position)
{
	int row = Pages_FindMenu(page);
	if (row == -1)
	{
		return false;
	}
	g_iPagesGroup[client] = g_SitePages[page].group;
	g_iPagesRow[client] = position;
	FakeClientCommand(client, "%s from:sm_pages", g_sPageMenus[row][1]);
	return true;
}

/** Pages for players of 18 and older (include/titan/arcade.inc). */
static bool Pages_IsArcade(int page)
{
	return Pages_IsArcadePath(g_SitePages[page].path);
}

bool Pages_IsArcadePath(const char[] path)
{
	return StrContains(path, "/arcade/") == 0;
}

/* ---------------------------------- menu ----------------------------------- */

static bool Pages_Offered(int page)
{
	int year, month, day, hour, minute, weekday;
	Titan_UtcParts(GetTime(), year, month, day, hour, minute, weekday);
	return Pages_InSeason(g_SitePages[page].from, g_SitePages[page].to, month * 100 + day);
}

/** The menu from its first screen. Back opens !settings when that opened it, else !today. */
void Pages_ShowFrom(int client, bool settings)
{
	g_bPagesFromSettings[client] = settings;
	Pages_Show(client);
}

/** The seasonal pages that run now, then the groups. */
static void Pages_Show(int client)
{
	if (!Players_IsHuman(client))
	{
		return;
	}
	Menu menu = new Menu(Menu_Pages, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	TitanMenu_SetTitle(menu, "Website pages");
	Pages_AddRows(menu, PageGroup_Season);
	char info[8];
	for (int group = PageGroup_Season + 1; group < PAGE_GROUPS; group++)
	{
		Format(info, sizeof(info), "g%d", group);
		menu.AddItem(info, g_sPageGroups[group]);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

void Pages_ShowGroup(int client, int group, int position)
{
	if (group == PageGroup_Season)
	{
		Pages_Show(client);
		return;
	}
	Menu menu = new Menu(Menu_Pages, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	char title[64];
	Format(title, sizeof(title), "Website pages -> %s", g_sPageGroups[group]);
	TitanMenu_SetTitle(menu, title);
	Pages_AddRows(menu, group);
	menu.ExitBackButton = true;
	menu.DisplayAt(client, position, MENU_TIME_FOREVER);
}

static void Pages_AddRows(Menu menu, int group)
{
	char info[8], row[48];
	for (int i = 0; i < sizeof(g_SitePages); i++)
	{
		if (g_SitePages[i].group == group && Pages_Offered(i))
		{
			IntToString(i, info, sizeof(info));
			bool inGame = PlayerMenus_Find(g_SitePages[i].path) != -1 || Pages_FindMenu(i) != -1;
			FormatEx(row, sizeof(row), "%s%s", g_SitePages[i].title, inGame ? "" : " (website)");
			menu.AddItem(info, row);
		}
	}
}

/** Both menus: a row is "g<group>" or the number of a page. */
public int Menu_Pages(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[8];
			menu.GetItem(item, info, sizeof(info));
			if (info[0] == 'g')
			{
				Pages_ShowGroup(client, StringToInt(info[1]), 0);
				return 0;
			}
			int page = StringToInt(info);
			int group = g_SitePages[page].group;
			int own = PlayerMenus_Find(g_SitePages[page].path);
			if (own != -1 && (!Pages_IsArcade(page) || TitanArcade_State(client) == TitanArcade_Allowed))
			{
				g_iPagesGroup[client] = group;
				g_iPagesRow[client] = menu.Selection;
				PlayerMenus_Open(client, own, group);
				return 0;
			}
			if (Pages_IsArcade(page))
			{
				// "/arcade/lottery" is !lottery: it asks for 18+ first, perhaps with a
				// menu of its own, so this one does not come back.
				FakeClientCommand(client, "sm_%s", g_SitePages[page].path[8]);
				return 0;
			}
			if (Pages_OpenMenu(client, page, menu.Selection))
			{
				return 0;
			}
			Pages_Open(client, page);
			Pages_ShowGroup(client, group, menu.Selection);
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				char info[8];
				menu.GetItem(0, info, sizeof(info));
				if (info[0] != 'g' && g_SitePages[StringToInt(info)].group != PageGroup_Season)
				{
					Pages_Show(client);
				}
				else if (g_bPagesFromSettings[client])
				{
					Command_Settings(client, 0);
				}
				else
				{
					Today_Show(client);
				}
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}
