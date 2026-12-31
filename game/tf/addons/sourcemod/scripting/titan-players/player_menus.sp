// titan-players: website pages as in-game menus (titantf/titan#1954), for
// players who turned web pages off in TF2, and for everyone who does not want
// to leave the game.
//   page -> page -> confirm -> done, and the page again
// titan.tf builds every page and runs every action with its own rules, limits
// and prices (apps/server/src/services/game/player-menus): this file only draws
// them. A new menu is one row of g_PlayerMenus and one provider there.
// A server that may not read player data, or a menu titan.tf does not know yet,
// opens the website page instead. What a pick does: player_menus_act.sp.
//
// scripts/game/docs-gen.ts reads the table for the command lists, and
// scripts/game/site-pages.test.ts checks it.

#include <titan/menu>
#include <titan/common/wrap>

#define PMENU_ID_LEN 64
#define PMENU_ROW_LEN 72
/** The menu was opened by its command: Back on its first page opens !today. */
#define PMENU_FROM_TODAY -1
/** Info of the last row, "Open on the website". */
#define PMENU_INFO_SITE "site"

enum struct PlayerMenu
{
	char commands[80]; // space separated, the one to show first
	char name[16];     // on titan.tf: PLAYER_MENUS in packages/game-contract
	char path[40];     // its page, as in g_SitePages
	char help[80];
}

PlayerMenu g_PlayerMenus[] =
{
	{ "sm_dailies sm_daily", "dailies", "/dailies", "See your daily tasks and collect rewards." },
	{ "sm_santa sm_secretsanta", "santa", "/secret-santa", "Give a gift and get one: Secret Santa." },
	{ "sm_giveaways sm_give sm_giveaway", "giveaways", "/arcade/giveaways", "See the running giveaways and join them (18+)." },
	{ "sm_lottery sm_luck sm_lucky sm_lot", "lottery", "/arcade/lottery", "See the lottery and buy tickets (18+)." },
	{ "sm_achievements sm_achievement", "achievements", "/u/<you>/achievements", "See your achievements and what comes next." },
	{ "sm_invite sm_referral sm_referrals", "referral", "/referrals", "Invite friends, or say who invited you. You both get gems." },
	{ "sm_advent", "advent", "/advent", "Open today's door of the advent calendar." },
	{ "sm_calendar sm_cal", "calendar", "/calendar", "See what is on now and next, and sign up for events." },
	{ "sm_maps", "maps", "/maps", "Look up maps: ratings and records, and rate them: sm_maps [name]" },
	{ "sm_weaponvotes sm_weaponvote", "weaponvotes", "/workshop/balance", "Vote on weapon changes other players suggest." },
	{ "sm_bank sm_key sm_keys", "bank", "/bank", "See your credits, gems and keys, and what each one is for." },
	{ "sm_supply sm_supplies", "supply", "/supply", "See what the Supply Store sells and order it." },
	{ "sm_market sm_bm sm_ls sm_listings", "market", "/market", "Find and buy items on the market, see your listings: sm_market [name]" },
	{ "sm_promo sm_promotions sm_prom sm_promotion", "promo", "/promotions", "Use a promo code: type it after the command." },
	{ "sm_crafting sm_craft sm_blueprint sm_blueprints", "crafting", "/blueprints", "Craft new items out of items you own." },
	{ "sm_collection sm_collections", "collection", "/collection", "See your collection book and add items to it: sm_collection [name]" },
	{ "sm_cards sm_card", "cards", "/inventory/cards", "See your trading cards and craft full sets." },
	{ "sm_drops", "drops", "/drops", "See what players found on our servers." },
	{ "sm_support sm_sup", "support", "/support", "See your tickets, answer staff or open a new one." },
	{ "sm_rules sm_rule sm_tos", "rules", "/rules", "Read the rules." },
	{ "sm_winrun sm_winruns", "winrun", "/win-run", "Start a win run: win games and climb its rewards." }
};

/** One page on the way to the one on the screen. */
enum struct PMenuPlace
{
	char page[PMENU_ID_LEN];
	int first; // first row of the page of rows the player was on
}

/** One row of the page on the screen (PlayerMenuRow in game-contract). */
enum struct PMenuRow
{
	char kind[8];
	char id[PMENU_ID_LEN];
	char text[PMENU_ROW_LEN];
	char confirm[256];
	char yes[PMENU_ROW_LEN];
	bool off;
	bool gap;
}

static StringMap s_hMenuByCommand;
int g_iPMenu[MAXPLAYERS + 1];          // row of g_PlayerMenus
static int s_iFrom[MAXPLAYERS + 1];          // group of the "Website pages" menu, or PMENU_FROM_TODAY
ArrayList g_hPMenuPlaces[MAXPLAYERS + 1];  // PMenuPlace: from the first page to the one shown
ArrayList g_hPMenuRows[MAXPLAYERS + 1];    // PMenuRow
char g_sPMenuTitle[MAXPLAYERS + 1][80];
static char s_sText[MAXPLAYERS + 1][512];    // wrapped
static char s_sSite[MAXPLAYERS + 1][PMENU_ID_LEN];

void PlayerMenus_Init()
{
	s_hMenuByCommand = new StringMap();
	char names[8][32];
	for (int i = 0; i < sizeof(g_PlayerMenus); i++)
	{
		int count = ExplodeString(g_PlayerMenus[i].commands, " ", names, sizeof(names), sizeof(names[]));
		for (int j = 0; j < count; j++)
		{
			s_hMenuByCommand.SetValue(names[j], i);
			RegConsoleCmd(names[j], Command_PlayerMenu, g_PlayerMenus[i].help);
		}
	}
}

void PlayerMenus_OnDisconnect(int client)
{
	delete g_hPMenuPlaces[client];
	delete g_hPMenuRows[client];
	PMenuAct_OnDisconnect(client);
}

/** The menu of a website page, -1 without one. */
int PlayerMenus_Find(const char[] path)
{
	for (int i = 0; i < sizeof(g_PlayerMenus); i++)
	{
		if (StrEqual(g_PlayerMenus[i].path, path))
		{
			return i;
		}
	}
	return -1;
}

public Action Command_PlayerMenu(int client, int args)
{
	char command[32];
	GetCmdArg(0, command, sizeof(command));
	Titan_StringToLower(command);
	int which;
	if (!Players_IsHuman(client) || !s_hMenuByCommand.GetValue(command, which))
	{
		return Plugin_Handled;
	}
	if (Pages_IsArcadePath(g_PlayerMenus[which].path))
	{
		Action gate;
		if (!TitanArcade_Command(client, gate))
		{
			return gate;
		}
	}
	char typed[PMENU_ID_LEN - 5];
	Lists_Typed(args, typed, sizeof(typed));
	PlayerMenus_Open(client, which, PMENU_FROM_TODAY, typed);
	return Plugin_Handled;
}

/** Open a menu on its first page, or on what fits `typed`. Back on the first page goes to `from`. */
void PlayerMenus_Open(int client, int which, int from, const char[] typed = "")
{
	PMenu_StopTyping(client);
	g_iPMenu[client] = which;
	s_iFrom[client] = from;
	delete g_hPMenuPlaces[client];
	g_hPMenuPlaces[client] = new ArrayList(sizeof(PMenuPlace));
	PMenu_Push(client, "");
	if (typed[0] != '\0')
	{
		char page[PMENU_ID_LEN];
		FormatEx(page, sizeof(page), "find:%s", typed);
		PMenu_Push(client, page);
	}
	PMenu_Ask(client);
}

/* ---------------------------------- places --------------------------------- */

void PMenu_Push(int client, const char[] page)
{
	PMenuPlace place;
	strcopy(place.page, sizeof(place.page), page);
	g_hPMenuPlaces[client].PushArray(place);
}

/** The page the player is on, or goes to. */
void PMenu_Here(int client, PMenuPlace place)
{
	g_hPMenuPlaces[client].GetArray(g_hPMenuPlaces[client].Length - 1, place);
}

/** titan.tf answered with `page`: back to it when the player came through it, else it takes the place of the last one. */
static void PMenu_Arrive(int client, const char[] page)
{
	PMenuPlace place;
	for (int i = g_hPMenuPlaces[client].Length - 1; i >= 0; i--)
	{
		g_hPMenuPlaces[client].GetArray(i, place);
		if (StrEqual(place.page, page))
		{
			g_hPMenuPlaces[client].Resize(i + 1);
			return;
		}
	}
	strcopy(place.page, sizeof(place.page), page);
	place.first = 0;
	g_hPMenuPlaces[client].SetArray(g_hPMenuPlaces[client].Length - 1, place);
}

/** Back: the page before this one, or where the menu was opened. */
static void PMenu_Back(int client)
{
	if (g_hPMenuPlaces[client] != null && g_hPMenuPlaces[client].Length > 1)
	{
		g_hPMenuPlaces[client].Resize(g_hPMenuPlaces[client].Length - 1);
		PMenu_Ask(client);
	}
	else if (s_iFrom[client] == PMENU_FROM_TODAY)
	{
		Today_Show(client);
	}
	else
	{
		Pages_Back(client);
	}
}

/* ----------------------------------- read ---------------------------------- */

void PMenu_Ask(int client)
{
	char steamId[24], path[96];
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Pages_OpenPath(client, g_PlayerMenus[g_iPMenu[client]].path);
		return;
	}
	PMenuPlace place;
	PMenu_Here(client, place);
	FormatEx(path, sizeof(path), "/players/%s/menus/%s", steamId, g_PlayerMenus[g_iPMenu[client]].name);
	StringMap query = new StringMap();
	query.SetString("page", place.page);
	Titan_ShowLoading(client);
	Titan_LoadingRetry(client, PMenu_Retry);
	TitanAPI_Get(path, query, PMenu_OnScreen, GetClientUserId(client));
	delete query;
}

static void PMenu_Retry(int client, any data)
{
	if (g_hPMenuPlaces[client] != null)
	{
		PMenu_Ask(client);
	}
}

public void PMenu_OnScreen(int status, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !Titan_HideLoading(client) || g_hPMenuPlaces[client] == null)
	{
		return;
	}
	if (status == 200 && body != null)
	{
		PMenu_Read(client, view_as<JSONObject>(body));
		PMenu_Show(client);
		return;
	}
	if (status == 404 && g_hPMenuPlaces[client].Length > 1)
	{
		Players_Reply(client, "That is no longer there.");
		g_hPMenuPlaces[client].Resize(g_hPMenuPlaces[client].Length - 1);
		PMenu_Ask(client);
		return;
	}
	if (status == 403 || status == 404)
	{
		// This server may not ask for a player, or titan.tf does not know the menu yet.
		Pages_OpenPath(client, g_PlayerMenus[g_iPMenu[client]].path);
		return;
	}
	Titan_LoadingFailed(client, "titan.tf does not answer right now.");
}

/** Keep the page of an answer for the menus. */
void PMenu_Read(int client, JSONObject screen)
{
	char text[512], page[PMENU_ID_LEN];
	screen.GetString("page", page, sizeof(page));
	PMenu_Arrive(client, page);
	screen.GetString("title", g_sPMenuTitle[client], sizeof(g_sPMenuTitle[]));
	TitanAPI_SanitizeRemoteText(g_sPMenuTitle[client], sizeof(g_sPMenuTitle[]));
	// No TitanAPI_SanitizeRemoteText: it takes line breaks out. titan.tf cleaned both texts (screen.ts).
	screen.GetString("text", text, sizeof(text));
	Titan_WrapText(text, s_sText[client], sizeof(s_sText[]));
	screen.GetString("site", s_sSite[client], sizeof(s_sSite[]));
	delete g_hPMenuRows[client];
	g_hPMenuRows[client] = new ArrayList(sizeof(PMenuRow));
	JSONArray rows = view_as<JSONArray>(screen.Get("rows"));
	if (rows == null)
	{
		return;
	}
	for (int i = 0; i < rows.Length; i++)
	{
		JSONObject one = view_as<JSONObject>(rows.Get(i));
		PMenuRow row;
		one.GetString("kind", row.kind, sizeof(row.kind));
		one.GetString("id", row.id, sizeof(row.id));
		one.GetString("text", row.text, sizeof(row.text));
		one.GetString("confirm", row.confirm, sizeof(row.confirm));
		one.GetString("yes", row.yes, sizeof(row.yes));
		row.off = one.GetBool("off");
		row.gap = one.GetBool("gap");
		TitanAPI_SanitizeRemoteText(row.text, sizeof(row.text));
		TitanAPI_SanitizeRemoteText(row.yes, sizeof(row.yes));
		g_hPMenuRows[client].PushArray(row);
		delete one;
	}
	delete rows;
}

/* ----------------------------------- page ---------------------------------- */

void PMenu_Show(int client)
{
	char info[8], line[PMENU_ROW_LEN + 4];
	Menu menu = new Menu(Menu_PlayerMenu);
	if (s_sText[client][0] != '\0')
	{
		Titan_MenuTitle(menu, "%s\n \n%s", g_sPMenuTitle[client], s_sText[client]);
	}
	else
	{
		Titan_MenuTitle(menu, "%s", g_sPMenuTitle[client]);
	}
	PMenuRow row;
	for (int i = 0; i < g_hPMenuRows[client].Length; i++)
	{
		g_hPMenuRows[client].GetArray(i, row);
		IntToString(i, info, sizeof(info));
		FormatEx(line, sizeof(line), "%s%s", row.text, row.gap ? "\n " : "");
		menu.AddItem(info, line, row.off ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	if (s_sSite[client][0] != '\0')
	{
		menu.AddItem(PMENU_INFO_SITE, "Open on the website");
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "Nothing here right now.", ITEMDRAW_DISABLED);
	}
	PMenuPlace place;
	PMenu_Here(client, place);
	menu.ExitBackButton = true;
	menu.DisplayAt(client, Lists_First(place.first, menu.ItemCount), MENU_TIME_FOREVER);
}

public int Menu_PlayerMenu(Menu menu, MenuAction action, int client, int item)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[8];
			menu.GetItem(item, info, sizeof(info));
			PMenuPlace place;
			PMenu_Here(client, place);
			place.first = menu.Selection;
			g_hPMenuPlaces[client].SetArray(g_hPMenuPlaces[client].Length - 1, place);
			if (StrEqual(info, PMENU_INFO_SITE))
			{
				Pages_OpenPath(client, s_sSite[client]);
				PMenu_Show(client);
				return 0;
			}
			PMenu_Pick(client, StringToInt(info));
		}
		case MenuAction_Cancel:
		{
			if (item == MenuCancel_ExitBack)
			{
				PMenu_Back(client);
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}
