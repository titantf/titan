// titan-mvm: picking a gauntlet perk (#883, perks.sp). After a won wave every defender is offered
// three perks in a menu; one who has another menu open gets a chat line instead. The offer stands
// until the next wave begins, then an unpicked one gives its first perk that works in this run.
//   !perk          the offer again, !perk <1-3> picks without the menu
//   !perks         the perks you have

static int g_iPerkOffer[MAXPLAYERS + 1][PERKS_OFFERS];
static int g_iPerkOffers[MAXPLAYERS + 1];   // perks in the offer, 0 for no offer
static int g_iPerksRound;                   // goes up with every offer; an older menu does nothing
static StringMap g_hPerkOffersLeft;         // account id -> perks in the offer and the offer, of who left with one

void PerksMenu_Init()
{
	RegConsoleCmd("sm_perk", Command_Perk, "Pick your gauntlet perk after a won wave (MvM)");
	RegConsoleCmd("sm_perks", Command_Perks, "The gauntlet perks you have in this mission (MvM)");
	g_hPerkOffersLeft = new StringMap();
	HookEvent("player_spawn", Event_PerksMenuSpawn);
}

/** The player leaves: an offer they did not pick from is there again when they come back. */
void PerksMenu_Leave(int client)
{
	int account = GetSteamAccountID(client);
	if (g_iPerkOffers[client] > 0 && account != 0)
	{
		char key[16];
		IntToString(account, key, sizeof(key));
		int left[PERKS_OFFERS + 1];
		left[0] = g_iPerkOffers[client];
		for (int slot = 0; slot < PERKS_OFFERS; slot++)
		{
			left[slot + 1] = g_iPerkOffer[client][slot];
		}
		g_hPerkOffersLeft.SetArray(key, left, sizeof(left));
	}
	g_iPerkOffers[client] = 0;
}

public void Event_PerksMenuSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (g_hPerkOffersLeft.Size == 0 || !Mods_IsDefender(client))
	{
		return;
	}
	char key[16];
	IntToString(GetSteamAccountID(client), key, sizeof(key));
	int left[PERKS_OFFERS + 1];
	if (!g_hPerkOffersLeft.GetArray(key, left, sizeof(left)))
	{
		return;
	}
	g_hPerkOffersLeft.Remove(key);
	Perks_Load(client);
	g_iPerkOffers[client] = left[0];
	for (int slot = 0; slot < PERKS_OFFERS; slot++)
	{
		g_iPerkOffer[client][slot] = left[slot + 1];
	}
	Titan_PrintToChat(client, "Your perk is still to pick: type %s!perk%s.", TITAN_COLOR_GOLD, TITAN_COLOR_DEFAULT);
}

void PerksMenu_Reset()
{
	g_iPerksRound++;
	g_hPerkOffersLeft.Clear();
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iPerkOffers[client] = 0;
	}
}

/** Somebody has not picked yet. */
bool PerksMenu_Open()
{
	if (g_hPerkOffersLeft.Size > 0)
	{
		return true;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_iPerkOffers[client] > 0)
		{
			return true;
		}
	}
	return false;
}

/** The next wave begins: who has not picked gets the first perk of the offer that works, also a spectator or who left. */
void PerksMenu_Close()
{
	bool excluded[PERKS_COUNT];
	PerksEffects_Excluded(excluded);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_iPerkOffers[client] > 0 && Mvm_IsHuman(client))
		{
			PerksMenu_Pick(client, Perks_DefaultSlot(excluded, g_iPerkOffer[client], g_iPerkOffers[client]));
		}
		g_iPerkOffers[client] = 0;
	}
	StringMapSnapshot accounts = g_hPerkOffersLeft.Snapshot();
	char key[16];
	int left[PERKS_OFFERS + 1], offer[PERKS_OFFERS];
	for (int i = 0; i < accounts.Length; i++)
	{
		accounts.GetKey(i, key, sizeof(key));
		g_hPerkOffersLeft.GetArray(key, left, sizeof(left));
		for (int slot = 0; slot < PERKS_OFFERS; slot++)
		{
			offer[slot] = left[slot + 1];
		}
		Perks_AddAway(key, offer[Perks_DefaultSlot(excluded, offer, left[0])]);
	}
	delete accounts;
	g_hPerkOffersLeft.Clear();
}

/** Three perks for every defender after clearing `wave`. */
void PerksMenu_OfferAll(int wave)
{
	g_iPerksRound++;
	bool excluded[PERKS_COUNT];
	PerksEffects_Excluded(excluded);
	int qualities[PERKS_OFFERS], picks[PERKS_OFFERS];
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iPerkOffers[client] = 0;
		if (!Mods_IsDefender(client))
		{
			continue;
		}
		Perks_Load(client);
		for (int slot = 0; slot < PERKS_OFFERS; slot++)
		{
			qualities[slot] = Perks_OfferQuality(wave, GetRandomInt(0, 99));
			picks[slot] = GetRandomInt(0, 9999);
		}
		g_iPerkOffers[client] = Perks_RollOffer(g_iPerkLevel[client], excluded, qualities, picks, g_iPerkOffer[client]);
		if (g_iPerkOffers[client] == 0)
		{
			continue;
		}
		Titan_PrintToChat(client, "Wave won: pick a perk for the rest of the mission with %s!perk%s.", TITAN_COLOR_GOLD, TITAN_COLOR_DEFAULT);
		if (GetClientMenu(client) == MenuSource_None)
		{
			PerksMenu_Show(client);
		}
	}
}

static void PerksMenu_Show(int client)
{
	Menu menu = new Menu(PerksMenu_OnPick);
	Titan_MenuTitle(menu, "Pick a perk (rest of the mission)");
	Titan_MenuOffWeapons(menu);
	bool excluded[PERKS_COUNT];
	PerksEffects_Excluded(excluded);
	for (int slot = 0; slot < g_iPerkOffers[client]; slot++)
	{
		int perk = g_iPerkOffer[client][slot];
		int level = Perks_Level(client, perk) + 1;
		char title[32], quality[16], line[40], text[96], info[16];
		Perks_Title(perk, level, title, sizeof(title));
		Perks_QualityName(Perks_Quality(perk), quality, sizeof(quality));
		Perks_Line(perk, level, line, sizeof(line));
		FormatEx(text, sizeof(text), "%s (%s)\n%s", title, quality, line);
		FormatEx(info, sizeof(info), "%d:%d", g_iPerksRound, slot);
		menu.AddItem(info, text, Perks_IsWasted(excluded, g_iPerkOffer[client], g_iPerkOffers[client], slot) ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	menu.Display(client, 40);
}

public int PerksMenu_OnPick(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[16], parts[2][12];
		menu.GetItem(item, info, sizeof(info));
		if (ExplodeString(info, ":", parts, sizeof(parts), sizeof(parts[])) == 2 && StringToInt(parts[0]) == g_iPerksRound
			&& g_iPerkOffers[client] > 0 && Mods_IsDefender(client))
		{
			PerksMenu_Choose(client, StringToInt(parts[1]));
		}
		else
		{
			Titan_PrintToChat(client, "That perk offer is over. Type !perks to see yours.");
		}
	}
	return 0;
}

/** The player chose `slot`. A modifier voted on after the offer can make a perk do nothing (#3258): then they choose again. */
static void PerksMenu_Choose(int client, int slot)
{
	bool excluded[PERKS_COUNT];
	PerksEffects_Excluded(excluded);
	if (!Perks_IsWasted(excluded, g_iPerkOffer[client], g_iPerkOffers[client], slot))
	{
		PerksMenu_Pick(client, slot);
		return;
	}
	char name[32];
	Perks_Name(g_iPerkOffer[client][slot], name, sizeof(name));
	Titan_PrintToChat(client, "%s does not work in this run now: pick another perk.", name);
	PerksMenu_Show(client);
}

/** Takes the perk in `slot` of the player's offer, which ends the offer. */
static void PerksMenu_Pick(int client, int slot)
{
	if (slot < 0 || slot >= g_iPerkOffers[client])
	{
		return;
	}
	int perk = g_iPerkOffer[client][slot];
	g_iPerkOffers[client] = 0;
	Perks_Add(client, perk);
	char title[32], line[40];
	Perks_Title(perk, Perks_Level(client, perk), title, sizeof(title));
	Perks_Line(perk, Perks_Level(client, perk), line, sizeof(line));
	Titan_PrintToChat(client, "Your perk: %s%s%s (%s).", TITAN_COLOR_GOLD, title, TITAN_COLOR_DEFAULT, line);
}

public Action Command_Perk(int client, int args)
{
	if (!Mvm_IsHuman(client))
	{
		ReplyToCommand(client, "[titan-mvm] Players pick their perk in game.");
		return Plugin_Handled;
	}
	if (!Perks_Active())
	{
		Titan_PrintToChat(client, "There are no perks on this map.");
		return Plugin_Handled;
	}
	if (g_iPerkOffers[client] == 0 || !Mods_IsDefender(client))
	{
		Titan_PrintToChat(client, "You have no perk to pick. Defenders get to pick one after each won wave.");
		return Plugin_Handled;
	}
	char number[8];
	int slot;
	GetCmdArg(1, number, sizeof(number));
	if (StringToIntEx(number, slot) == strlen(number) && slot >= 1 && slot <= g_iPerkOffers[client])
	{
		PerksMenu_Choose(client, slot - 1);
	}
	else
	{
		PerksMenu_Show(client);
	}
	return Plugin_Handled;
}

public Action Command_Perks(int client, int args)
{
	if (!Mvm_IsHuman(client))
	{
		ReplyToCommand(client, "[titan-mvm] Players see their perks in game.");
		return Plugin_Handled;
	}
	char list[512], title[32];
	for (int perk = 0; perk < PERKS_COUNT; perk++)
	{
		if (Perks_Level(client, perk) == 0)
		{
			continue;
		}
		Perks_Title(perk, Perks_Level(client, perk), title, sizeof(title));
		if (list[0] != '\0')
		{
			StrCat(list, sizeof(list), ", ");
		}
		StrCat(list, sizeof(list), title);
	}
	if (list[0] == '\0')
	{
		Titan_PrintToChat(client, "You have no perks yet. Defenders pick one after each won wave of a mission.");
	}
	else
	{
		Titan_PrintToChat(client, "Your perks: %s.", list);
	}
	return Plugin_Handled;
}
