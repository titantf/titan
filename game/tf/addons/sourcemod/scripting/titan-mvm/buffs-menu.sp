// titan-mvm: the menu of !buffs and paying for a team buff together (#2006, buffs.sp).
//   !buffs                     the menu, also in !upgrades
//   !buffs <name>              buys it without the menu: damage, resist, reload, speed, regen, teamspeed, heal,
//                              respawn, crits, uber, repair
//   !buffs <name> <amount>     puts that much towards a team buff
//
// Chipping in: one team buff at a time collects. What a player puts in is a promise, and no cash is taken before the
// price is reached. Then everybody who still has theirs pays at once; who spent it meanwhile drops out and the buff
// goes on collecting. It ends without costing anybody anything after BUFFS_POT_SECONDS, with the wave, or when
// somebody buys a team buff alone.

static int s_iPotItem = -1;                 // the team buff that collects, -1 for none
static float s_fPotEnds;
static int s_iPotPut[MAXPLAYERS + 1];       // what each player promised
static bool s_bPayFromTeam[MAXPLAYERS + 1]; // the page of a team buff was opened from the list of them: Back goes there (#4295)

void BuffsMenu_Init()
{
	RegConsoleCmd("sm_buffs", Command_Buffs, "Spend leftover cash on buffs until the wave ends (MvM): sm_buffs [buff] [amount]");
}

void BuffsMenu_Forget(int client)
{
	s_iPotPut[client] = 0;
	if (s_iPotItem != -1 && BuffsMenu_PotTotal() == 0)
	{
		BuffsMenu_EndPot("");
	}
}

static int BuffsMenu_PotTotal()
{
	int total = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		total += s_iPotPut[client];
	}
	return total;
}

/** Nobody pays. `why` goes to everybody when a buff was collecting. */
void BuffsMenu_EndPot(const char[] why)
{
	bool open = s_iPotItem != -1;
	s_iPotItem = -1;
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iPotPut[client] = 0;
	}
	if (open && why[0] != '\0')
	{
		Titan_PrintToChatAll("%s", why);
	}
}

/** Once a second. */
void BuffsMenu_TickPot()
{
	if (s_iPotItem != -1 && GetGameTime() >= s_fPotEnds)
	{
		BuffsMenu_EndPot("Not enough cash came together for the team buff. Nobody paid anything.");
	}
}

public Action Command_Buffs(int client, int args)
{
	if (client < 1 || !IsClientInGame(client))
	{
		ReplyToCommand(client, "[titan-mvm] Players open the buffs menu in game.");
		return Plugin_Handled;
	}
	if (args < 1)
	{
		BuffsMenu_Show(client);
		return Plugin_Handled;
	}
	char key[16];
	GetCmdArg(1, key, sizeof(key));
#if defined TITAN_BOTS_BUY
	if (StrEqual(key, "pick")) // a bot has no screen: picks this line of a menu that was open
	{
		char info[32];
		GetCmdArg(2, info, sizeof(info));
		BuffsMenu_Picked(client, info);
		return Plugin_Handled;
	}
#endif
	int item = Buffs_Find(key);
	if (item == -1)
	{
		Titan_PrintToChat(client, "Type !buffs for the menu, or !buffs with damage, resist, reload, speed, regen, teamspeed, heal, respawn, crits, uber or repair.");
	}
	else if (args >= 2 && Buffs_IsTeam(item))
	{
		char typed[16];
		int amount;
		GetCmdArg(2, typed, sizeof(typed));
		if (StringToIntEx(typed, amount) != strlen(typed) || amount <= 0) // "2k" and "2,000" are not 2
		{
			Titan_PrintToChat(client, "Type how much to put in as a whole number, such as !buffs crits 2000.");
			return Plugin_Handled;
		}
		BuffsMenu_Put(client, item, amount);
	}
	else
	{
		BuffsMenu_Buy(client, item);
	}
	return Plugin_Handled;
}

/** For the !upgrades menu. */
void Buffs_AddItem(Menu menu)
{
	if (Buffs_On())
	{
		menu.AddItem("buffs", "Buffs for spare cash");
	}
}

/** True when that line was picked: the buffs menu opens. */
bool Buffs_Chosen(int client, const char[] info)
{
	if (!StrEqual(info, "buffs"))
	{
		return false;
	}
	BuffsMenu_Show(client);
	return true;
}

/** Alone, or the rest of what the team collects for it. */
static void BuffsMenu_Buy(int client, int item)
{
	if (item == s_iPotItem)
	{
		BuffsMenu_Put(client, item, Buffs_PriceNow(client, item));
	}
	else
	{
		Buffs_Buy(client, item);
	}
}

// ---- together ----

static void BuffsMenu_Put(int client, int item, int amount)
{
	char why[BUFFS_WHY_LEN], name[48], put[16], total[16], price[16], who[MAX_NAME_LENGTH];
	if (!Buffs_Allowed(client, item, why, sizeof(why)))
	{
		Titan_PrintToChat(client, "%s", why);
		return;
	}
	if (s_iPotItem != -1 && s_iPotItem != item)
	{
		Buffs_Name(s_iPotItem, name, sizeof(name));
		Titan_PrintToChat(client, "The team is collecting for %s%s%s. One team buff at a time.", TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT);
		return;
	}
	int cost = Buffs_PriceNow(client, item);
	int pledge = Buffs_Pledge(amount, Buffs_Cash(client), s_iPotPut[client], cost - BuffsMenu_PotTotal());
	if (pledge <= 0)
	{
		Titan_PrintToChat(client, amount > 0 ? "You have no more cash to put in." : "Type how much to put in, such as !buffs crits 2000.");
		return;
	}
	if (s_iPotItem == -1)
	{
		s_iPotItem = item;
		s_fPotEnds = GetGameTime() + BUFFS_POT_SECONDS;
	}
	s_iPotPut[client] += pledge;
	Buffs_Name(item, name, sizeof(name));
	Titan_CleanClientName(client, who, sizeof(who));
	Titan_FormatNumber(pledge, put, sizeof(put));
	Titan_FormatNumber(BuffsMenu_PotTotal(), total, sizeof(total));
	Titan_FormatNumber(cost, price, sizeof(price));
	Titan_PrintToChatAll("%s puts $%s towards %s%s%s ($%s of $%s). Chip in with !buffs.", who, put, TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT, total, price);
	if (BuffsMenu_PotTotal() >= cost)
	{
		BuffsMenu_Settle(item, cost);
	}
}

/** The price is reached: everybody pays, unless somebody has spent theirs. */
static void BuffsMenu_Settle(int item, int cost)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_iPotPut[client] > 0 && (!Buffs_IsBuyer(client) || Buffs_Cash(client) < s_iPotPut[client]))
		{
			s_iPotPut[client] = 0;
			if (IsClientInGame(client))
			{
				Titan_PrintToChat(client, "You no longer have the cash you put in, so it does not count.");
			}
		}
	}
	if (BuffsMenu_PotTotal() < cost)
	{
		Titan_PrintToChatAll("Somebody spent what they put in. The team buff still needs cash: !buffs.");
		return;
	}
	int buyer = 0;
	char names[512], who[MAX_NAME_LENGTH], name[48];
	for (int client = 1; client <= MaxClients; client++)
	{
		int amount = s_iPotPut[client];
		if (amount <= 0 || !Buffs_Pay(client, item, amount))
		{
			continue;
		}
		Titan_CleanClientName(client, who, sizeof(who));
		if (buyer != 0)
		{
			StrCat(names, sizeof(names), ", ");
		}
		StrCat(names, sizeof(names), who);
		buyer = client;
	}
	BuffsMenu_EndPot("");
	if (buyer != 0)
	{
		Buffs_Name(item, name, sizeof(name));
		Titan_PrintToChatAll("The team has %s%s%s, paid by %s.", TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT, names);
		Buffs_Give(buyer, item);
	}
}

// ---- the menu ----

/** The line under the title: what the player should know before they buy. */
static void BuffsMenu_Note(char[] out, int maxlen)
{
	if (AutoUpgrade_QuestBlocks())
	{
		strcopy(out, maxlen, "Buying ends the no upgrades side quest");
	}
	else if (!UpExt_Run())
	{
		strcopy(out, maxlen, "After a buy: no stock records this run");
	}
	else
	{
		strcopy(out, maxlen, "Buffs end with the wave");
	}
}

static Menu BuffsMenu_New(int client, const char[] title)
{
	s_bPayFromTeam[client] = false;
	char cash[16], note[64];
	Titan_FormatNumber(Buffs_Cash(client), cash, sizeof(cash));
	BuffsMenu_Note(note, sizeof(note));
	Menu menu = new Menu(BuffsMenu_OnPick);
	Titan_MenuTitle(menu, "%s (you have $%s)\n%s", title, cash, note);
	return menu;
}

static void BuffsMenu_Display(Menu menu, int client, bool back)
{
	menu.ExitBackButton = back;
	Titan_FitMenu(menu, "buffs");
	menu.Display(client, MENU_TIME_FOREVER);
}

/** The first page. */
static void BuffsMenu_Show(int client)
{
	char why[BUFFS_WHY_LEN], text[96], name[48], total[16], price[16];
	if (Buffs_Closed(client, why, sizeof(why)))
	{
		Titan_PrintToChat(client, "%s", why);
		return;
	}
	Menu menu = BuffsMenu_New(client, "Buffs");
	if (s_iPotItem != -1)
	{
		Buffs_Name(s_iPotItem, name, sizeof(name));
		Titan_FormatNumber(BuffsMenu_PotTotal(), total, sizeof(total));
		Titan_FormatNumber(Buffs_PriceNow(client, s_iPotItem), price, sizeof(price));
		FormatEx(text, sizeof(text), FIT_FILLER ... FIT_NAME ... "\n$%s of $%s", "Chip in: ", name, total, price);
		menu.AddItem("pot", text);
	}
	menu.AddItem("me", "For me, until the wave ends");
	if (Buffs_TeamWait() > 0)
	{
		FormatEx(text, sizeof(text), "For the team (again in %d s)", Buffs_TeamWait());
	}
	else
	{
		strcopy(text, sizeof(text), Mods_WaveRunning() ? "For the team, right now" : "For the team (while a wave runs)");
	}
	menu.AddItem("team", text);
	if (TF2_GetPlayerClass(client) == TFClass_Engineer)
	{
		BuffsMenu_AddItem(menu, client, BUFFS_REPAIR);
	}
	BuffsMenu_Display(menu, client, false);
}

/** The buffs for the player, or those for the team. */
static void BuffsMenu_ShowList(int client, bool team)
{
	Menu menu = BuffsMenu_New(client, team ? "Buffs for the team" : "Buffs for me");
	for (int item = team ? BUFFS_TEAM_SPEED : 0; item <= (team ? BUFFS_TEAM_UBER : BUFFS_SELF - 1); item++)
	{
		BuffsMenu_AddItem(menu, client, item);
	}
	BuffsMenu_Display(menu, client, true);
}

/** "Damage +15% $6,000 (1/3)": within TITAN_MENU_WIDTH (#2853). Greyed out when it cannot be bought now. */
static void BuffsMenu_AddItem(Menu menu, int client, int item)
{
	char why[BUFFS_WHY_LEN], name[48], price[16], text[96], info[24];
	int cost = Buffs_PriceNow(client, item);
	bool can = Buffs_Allowed(client, item, why, sizeof(why));
	Buffs_Name(item, name, sizeof(name));
	if (cost == 0)
	{
		FormatEx(text, sizeof(text), FIT_NAME ... ", all %d bought", name, Buffs_Limit(item));
	}
	else
	{
		Titan_FormatNumber(cost, price, sizeof(price));
		FormatEx(text, sizeof(text), FIT_NAME ... " $%s (%d/%d)", name, price, Buffs_Bought(client, item), Buffs_Limit(item));
	}
	// A team buff can be paid together: its own page says what the player can do.
	FormatEx(info, sizeof(info), "%s:%d:%d", Buffs_IsTeam(item) ? "pay" : "buy", item, cost);
	menu.AddItem(info, text, can && (Buffs_IsTeam(item) || Buffs_Cash(client) >= cost) ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
}

/** One team buff: all of it, or a part. */
static void BuffsMenu_ShowPay(int client, int item)
{
	char why[BUFFS_WHY_LEN], name[48];
	if (!Buffs_Allowed(client, item, why, sizeof(why)))
	{
		Titan_PrintToChat(client, "%s", why);
		return;
	}
	int cost = Buffs_PriceNow(client, item);
	int missing = cost - (s_iPotItem == item ? BuffsMenu_PotTotal() : 0);
	int has = Buffs_Cash(client) - s_iPotPut[client];
	Buffs_Name(item, name, sizeof(name));
	Menu menu = BuffsMenu_New(client, name);
	BuffsMenu_AddPart(menu, item, missing < cost ? "Pay the rest" : "Pay all of it", missing, missing, has, cost);
	BuffsMenu_AddPart(menu, item, "Put in half", cost / 2, missing, has, cost);
	BuffsMenu_AddPart(menu, item, "Put in a quarter", cost / 4, missing, has, cost);
	BuffsMenu_Display(menu, client, true);
}

static void BuffsMenu_AddPart(Menu menu, int item, const char[] label, int amount, int missing, int has, int cost)
{
	char part[16], text[64], info[32];
	if (amount > missing || (amount == missing && StrContains(label, "Pay") != 0))
	{
		return; // paying the rest is the same
	}
	Titan_FormatNumber(amount, part, sizeof(part));
	FormatEx(text, sizeof(text), "%s ($%s)", label, part);
	FormatEx(info, sizeof(info), "%s:%d:%d:%d", amount == cost ? "buy" : "put", item, cost, amount);
	menu.AddItem(info, text, has >= amount ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
}

public int BuffsMenu_OnPick(Menu menu, MenuAction action, int client, int choice)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && choice == MenuCancel_ExitBack)
	{
		char why[BUFFS_WHY_LEN];
		if (s_bPayFromTeam[client] && !Buffs_Closed(client, why, sizeof(why)))
		{
			BuffsMenu_ShowList(client, true);
			return 0;
		}
		BuffsMenu_Show(client);
	}
	else if (action == MenuAction_Select)
	{
		char info[32];
		menu.GetItem(choice, info, sizeof(info));
		BuffsMenu_Picked(client, info);
	}
	return 0;
}

static void BuffsMenu_Picked(int client, const char[] info)
{
	char parts[4][12], why[BUFFS_WHY_LEN];
	if (Buffs_Closed(client, why, sizeof(why)))
	{
		Titan_PrintToChat(client, "%s", why);
		return;
	}
	if (StrEqual(info, "me") || StrEqual(info, "team"))
	{
		BuffsMenu_ShowList(client, StrEqual(info, "team"));
		return;
	}
	if (StrEqual(info, "pot"))
	{
		if (s_iPotItem != -1)
		{
			BuffsMenu_ShowPay(client, s_iPotItem);
		}
		else
		{
			BuffsMenu_Show(client);
		}
		return;
	}
	int count = ExplodeString(info, ":", parts, sizeof(parts), sizeof(parts[]));
	int item = StringToInt(parts[1]);
	if (count < 3 || !Buffs_IsItem(item))
	{
		return;
	}
	if (StrEqual(parts[0], "pay"))
	{
		BuffsMenu_ShowPay(client, item);
		s_bPayFromTeam[client] = true;
		return;
	}
	if (StringToInt(parts[2]) != Buffs_PriceNow(client, item))
	{
		Titan_PrintToChat(client, "The price has changed since the menu opened. Nothing was bought.");
	}
	else if (StrEqual(parts[0], "put") && count == 4)
	{
		BuffsMenu_Put(client, item, StringToInt(parts[3]));
	}
	else
	{
		BuffsMenu_Buy(client, item);
	}
	if (Buffs_IsTeam(item) || item == BUFFS_REPAIR)
	{
		return; // back to the fight
	}
	BuffsMenu_ShowList(client, false);
}
