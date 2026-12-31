// titan-casino: casino hub menu, game explanations and rulesets
// (legacy titan/casino/menu.sp + command.sp). "Bounty Hunt" opens titan-bounty
// (`sm_bounty`) and the back button returns to the store hub (`sm_store`).
// A game opens on one press; "How it works" holds the texts and rules (#2029).

enum CasinoGame
{
	Game_None = 0,
	Game_Bounty,
	Game_Jackpot,
	Game_Towers,
	Game_Rps,
	Game_Coinflip
};

static CasinoGame s_Selected[MAXPLAYERS + 1];

static const char s_GameNames[][] =
{
	"",
	"Bounty",
	"Jackpot",
	"Towers",
	"Betrayal Rock, Paper, Scissors",
	"Coinflip"
};

void Menu_Init()
{
	static const char aliases[][] = { "sm_mg", "sm_mini", "sm_minigame", "sm_minigames", "sm_game", "sm_games", "sm_arcade", "sm_casino" };
	for (int i = 0; i < sizeof(aliases); i++)
	{
		RegConsoleCmd(aliases[i], Command_Casino, "Open the casino");
	}
}

public Action Command_Casino(int client, int args)
{
	Action gate;
	if (!TitanArcade_Command(client, gate))
	{
		return gate;
	}
	if (!Casino_IsHuman(client))
	{
		return Plugin_Handled;
	}
	float startedAt = GetEngineTime();
	Menu_ShowHub(client);
	TitanPerf_Log("casino", "cache", startedAt);
	return Plugin_Handled;
}

void Menu_ShowHub(int client)
{
	char coins[24];
	Titan_FormatAmount(Casino_LuckyCoins(client), coins, sizeof(coins));

	Menu menu = new Menu(Menu_HubHandler, MenuAction_Select | MenuAction_Cancel | MenuAction_End);
	Titan_MenuTitle(menu, "Arcade\nLucky Coins: %s\n \n" ... TITAN_WINNINGS_NOTE, coins);
	menu.AddItem("1", "Bounty Hunt");
	menu.AddItem("2", "Jackpot");
	menu.AddItem("3", "Towers");
	menu.AddItem("4", "Betrayal Rock, Paper, Scissors");
	menu.AddItem("5", "Coinflip");
	menu.AddItem("help", "How it works");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_HubHandler(Menu menu, MenuAction action, int client, int param)
{
	switch (action)
	{
		case MenuAction_Select:
		{
			char info[8];
			menu.GetItem(param, info, sizeof(info));
			if (StrEqual(info, "help"))
			{
				Menu_ShowHelp(client);
				return 0;
			}
			s_Selected[client] = view_as<CasinoGame>(StringToInt(info));
			Menu_Play(client);
		}
		case MenuAction_Cancel:
		{
			if (param == MenuCancel_ExitBack && Casino_IsHuman(client))
			{
				FakeClientCommand(client, "sm_store");
			}
		}
		case MenuAction_End:
		{
			delete menu;
		}
	}
	return 0;
}

/** Which game to read about. */
static void Menu_ShowHelp(int client)
{
	Menu menu = new Menu(Menu_HelpHandler, MenuAction_Select | MenuAction_Cancel | MenuAction_End);
	Titan_MenuTitle(menu, "Arcade -> How it works");
	char info[8];
	for (int i = 1; i < sizeof(s_GameNames); i++)
	{
		IntToString(i, info, sizeof(info));
		menu.AddItem(info, s_GameNames[i]);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_HelpHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack && Casino_IsHuman(client))
	{
		Menu_ShowHub(client);
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(param, info, sizeof(info));
		s_Selected[client] = view_as<CasinoGame>(StringToInt(info));
		Menu_ShowExplanation(client);
	}
	return 0;
}

static void Menu_Play(int client)
{
	if (!TitanArcade_CanPlay(client))
	{
		return;
	}
	switch (s_Selected[client])
	{
		case Game_Bounty: FakeClientCommand(client, "sm_bounty");
		case Game_Jackpot: Jackpot_Command(client, "");
		case Game_Towers: Towers_Command(client);
		case Game_Rps: Duels_ShowGameMenu(client, Duel_Rps);
		case Game_Coinflip: Duels_ShowGameMenu(client, Duel_Coinflip);
		default: Menu_ShowHub(client);
	}
}

static void Menu_ShowExplanation(int client)
{
	CasinoGame game = s_Selected[client];
	if (game == Game_None)
	{
		Menu_ShowHub(client);
		return;
	}
	char title[96];
	Format(title, sizeof(title), "Arcade -> %s", s_GameNames[game]);
	Panel panel = new Panel();
	Titan_PanelTitle(panel, title);
	switch (game)
	{
		case Game_Bounty:
		{
			panel.DrawText("Place a bounty reward on a player with credits.");
			panel.DrawText("The player who eliminates said player wins the");
			panel.DrawText("total bounty amount placed by everyone.");
			panel.DrawText("You can also find the list of active bounties and");
			panel.DrawText("try to eliminate those players listed.");
		}
		case Game_Jackpot:
		{
			panel.DrawText("Put Lucky Coins into the pot to enter. The");
			panel.DrawText("winner takes the entire pot home.");
			panel.DrawText("The more a player puts in, the higher the");
			panel.DrawText("chance to win the pot.");
			panel.DrawText("The pot will start picking the winner in 15 seconds");
			panel.DrawText("after there are 2 players in the pot. The pot will");
			panel.DrawText("reset its timer when another player joins the pot.");
		}
		case Game_Towers:
		{
			panel.DrawText("A game costs 15 Lucky Coins.");
			panel.DrawText("This game functions as minesweeper, avoid the");
			panel.DrawText("bombs and climb the tower. Every row you clear");
			panel.DrawText("pays more credits.");
			panel.DrawText("You can leave the tower with your current winnings");
			panel.DrawText("any time you wish, if you think you cannot continue.");
			panel.DrawText("Leave before the first row and you get your Lucky");
			panel.DrawText("Coins back.");
		}
		case Game_Rps:
		{
			panel.DrawText("Practice with AI or challenge someone on the server");
			panel.DrawText("to an intense battle of RPS!");
			panel.DrawText("Make your selection and crown the winner. The winner");
			panel.DrawText("gets the Lucky Coins of both players.");
		}
		case Game_Coinflip:
		{
			panel.DrawText("Flip a coin for fun or challenge someone on the server");
			panel.DrawText("to an intense battle of coinflip!");
			panel.DrawText("Make your selection and crown the winner. The winner");
			panel.DrawText("gets the Lucky Coins of both players.");
		}
	}
	panel.DrawItem("Play Game");
	panel.DrawItem("Game Rules");
	for (int i = 0; i < 5; i++)
	{
		panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	}
	panel.DrawItem("Return to Arcade");
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem("Leave Arcade", ITEMDRAW_CONTROL);
	panel.Send(client, Menu_ExplanationHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Menu_ExplanationHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select)
	{
		return 0;
	}
	switch (key)
	{
		case 1: Menu_Play(client);
		case 2: Menu_ShowRules(client);
		case 8: Menu_ShowHub(client);
		case 10: s_Selected[client] = Game_None;
	}
	return 0;
}

static void Menu_ShowRules(int client)
{
	CasinoGame game = s_Selected[client];
	char title[96];
	Format(title, sizeof(title), "Arcade -> %s", s_GameNames[game]);
	Panel panel = new Panel();
	Titan_PanelTitle(panel, title);
	switch (game)
	{
		case Game_Bounty:
		{
			panel.DrawText("Players: ∞");
			panel.DrawText("Game Type: Passive");
			panel.DrawText("Entry Type: -");
			panel.DrawText("Winners: 1");
			panel.DrawText("Betting Range: $0.10 - $10,000");
		}
		case Game_Jackpot:
		{
			panel.DrawText("Players: 2 - 32");
			panel.DrawText("Game Type: Party");
			panel.DrawText("Entry Type: Lucky Coins");
			panel.DrawText("Winners: 1");
			panel.DrawText("To Enter: 1 - 100,000 Lucky Coins");
		}
		case Game_Towers:
		{
			panel.DrawText("Players: 1");
			panel.DrawText("Game Type: Solo");
			panel.DrawText("Entry Type: 15 Lucky Coins");
			panel.DrawText("Winners: 0 or 1");
			panel.DrawText("Wins: $0.30 - $45.00 in credits");
		}
		default:
		{
			panel.DrawText("Players: 2");
			panel.DrawText("Game Type: Duo");
			panel.DrawText("Entry Type: Lucky Coins");
			panel.DrawText("Winners: 1");
			panel.DrawText("To Enter: 0 - 100,000 Lucky Coins");
		}
	}
	panel.CurrentKey = 6; // the lines above are text; the keys below stay the same
	panel.DrawItem("Play Game");
	panel.DrawItem("Game Explanation");
	panel.DrawItem("Return to Arcade");
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem("Leave Arcade", ITEMDRAW_CONTROL);
	panel.Send(client, Menu_RulesHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Menu_RulesHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select)
	{
		return 0;
	}
	switch (key)
	{
		case 6: Menu_Play(client);
		case 7: Menu_ShowExplanation(client);
		case 8: Menu_ShowHub(client);
		case 10: s_Selected[client] = Game_None;
	}
	return 0;
}
