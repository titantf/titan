// titan-casino: how many Lucky Coins to play for (#2029). One menu for the
// jackpot and both duels, so nobody has to type a command to start: the last
// stake first, then the presets the player can pay. Typing the amount after
// the command still works. The jackpot asks once more before it takes the
// coins; a duel takes them only after the opponent and the side are picked.

enum StakeFor
{
	Stake_Jackpot = 0,
	Stake_Coinflip,
	Stake_Rps
};

#define STAKE_KINDS 3

/** A duel leaves out the last one: with "Just for fun" and the last stake its list fills one page. */
static const int s_Presets[] = { 10, 25, 100, 1000, 10000, 100000 };

static const char s_Commands[STAKE_KINDS][] = { "jackpot", "coinbet", "rpsbet" };
static const char s_Titles[STAKE_KINDS][] = { "Jackpot", "Coinflip duel", "RPS battle" };

static StakeFor s_For[MAXPLAYERS + 1];
static int s_Coins[MAXPLAYERS + 1];             // the jackpot stake waiting for its yes
static int s_Last[MAXPLAYERS + 1][STAKE_KINDS]; // the last stake per game (-1 = none)

void Stakes_ResetClient(int client)
{
	s_Coins[client] = 0;
	for (int i = 0; i < STAKE_KINDS; i++)
	{
		s_Last[client][i] = -1;
	}
}

void Stakes_Init()
{
	for (int i = 1; i <= MaxClients; i++)
	{
		Stakes_ResetClient(i);
	}
}

StakeFor Stakes_OfDuel(DuelGame game)
{
	return game == Duel_Coinflip ? Stake_Coinflip : Stake_Rps;
}

/** The next stake menu of this game has `coins` on top. */
void Stakes_Remember(int client, StakeFor what, int coins)
{
	s_Last[client][what] = coins;
}

static void Stakes_Add(Menu menu, int coins, const char[] note)
{
	char info[16], label[64];
	IntToString(coins, info, sizeof(info));
	if (coins == 0)
	{
		strcopy(label, sizeof(label), "Just for fun");
	}
	else
	{
		Casino_CoinsText(coins, label, sizeof(label));
	}
	StrCat(label, sizeof(label), note);
	menu.AddItem(info, label);
}

void Stakes_Show(int client, StakeFor what)
{
	s_For[client] = what;
	int have = Casino_LuckyCoins(client);
	int last = s_Last[client][what];
	bool duel = what != Stake_Jackpot;
	char coins[40];
	Casino_CoinsText(have, coins, sizeof(coins));
	Menu menu = new Menu(Stakes_Handler);
	Titan_MenuTitle(menu, "%s\nYou have %s.\nOther amount: type !%s 25\n \n" ... TITAN_WINNINGS_NOTE, s_Titles[what], coins, s_Commands[what]);
	if (last > 0 && last <= have)
	{
		Stakes_Add(menu, last, " (last time)");
	}
	int count = duel ? sizeof(s_Presets) - 1 : sizeof(s_Presets);
	for (int i = 0; i < count; i++)
	{
		if (s_Presets[i] <= have && s_Presets[i] != last)
		{
			Stakes_Add(menu, s_Presets[i], "");
		}
	}
	if (menu.ItemCount == 0 && have > 0)
	{
		Stakes_Add(menu, have, " (all)"); // fewer than the smallest preset
	}
	if (duel)
	{
		Stakes_Add(menu, 0, "");
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "Play here to get Lucky Coins.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Stakes_Handler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack && Casino_IsHuman(client))
	{
		switch (s_For[client])
		{
			case Stake_Coinflip: Duels_ShowGameMenu(client, Duel_Coinflip);
			case Stake_Rps: Duels_ShowGameMenu(client, Duel_Rps);
			default: Menu_ShowHub(client);
		}
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(param, info, sizeof(info));
		int coins = StringToInt(info);
		if (s_For[client] == Stake_Jackpot)
		{
			s_Coins[client] = coins;
			Stakes_ShowJackpotConfirm(client);
		}
		else if (TitanArcade_CanPlay(client))
		{
			Duels_StartBet(client, s_For[client] == Stake_Coinflip ? Duel_Coinflip : Duel_Rps, coins);
		}
	}
	return 0;
}

/** The last step before the coins go into the pot. */
static void Stakes_ShowJackpotConfirm(int client)
{
	char coins[40];
	Casino_CoinsText(s_Coins[client], coins, sizeof(coins));
	Menu menu = new Menu(Stakes_JackpotHandler);
	Titan_MenuTitle(menu, "Jackpot\nPut in %s?\nOne player wins the whole pot.", coins);
	menu.AddItem("yes", "Yes, put them in");
	menu.AddItem("amount", "No, another amount");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Stakes_JackpotHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack && Casino_IsHuman(client))
	{
		Stakes_Show(client, Stake_Jackpot);
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(param, info, sizeof(info));
		if (!StrEqual(info, "yes"))
		{
			Stakes_Show(client, Stake_Jackpot);
		}
		else if (TitanArcade_CanPlay(client))
		{
			// The same checks as a typed amount: the round may have moved on.
			char amount[16];
			IntToString(s_Coins[client], amount, sizeof(amount));
			Jackpot_Command(client, amount);
		}
	}
	return 0;
}
