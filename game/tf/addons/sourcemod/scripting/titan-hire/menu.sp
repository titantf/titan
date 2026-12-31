// titan-hire: `!farmmarket`. A player without a job sees the offers of players
// who are here and can put one up; a player with a question or a job sees that.
// Every deal has a screen with the price, the fee and the rules before the yes.
// Back goes one screen up, to the page of the list the player left (#1915).

static const int MENU_PRICES[] = { 5, 10, 15, 20, 30, 40, 50, 75, 100, 150, 200, 300, 500 };
static const int MENU_MINUTES[] = { 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240 };

/** First row of the page each list was left on. */
enum struct HirePages
{
	int offers;
	int minutes;    // of an offer
	int prices;
	int shortest;
}

static HirePages s_Pages[MAXPLAYERS + 1];
static HireChoice s_LastOffer[MAXPLAYERS + 1]; // the last offer sent since they joined (price 0 = none)

void Menu_ResetClient(int client)
{
	s_Pages[client].offers = 0;
	s_Pages[client].minutes = 0;
	s_Pages[client].prices = 0;
	s_Pages[client].shortest = 0;
}

/** The offer just sent (g_Choice): the first screen can put it up again in one press (#2029). */
void Menu_RememberOffer(int client)
{
	s_LastOffer[client] = g_Choice[client];
}

void Menu_ForgetOffer(int client)
{
	s_LastOffer[client].price = 0;
}

/** Show a list with a Back from the page with row `first`; from the start when it got shorter since. */
static void Menu_DisplayPage(Menu menu, int client, int first)
{
	menu.ExitBackButton = true;
	menu.DisplayAt(client, first < menu.ItemCount ? first : 0, MENU_TIME_FOREVER);
}

/** The first screen, or the player's own question or job. */
void Menu_Open(int client)
{
	if (!TitanNoPay_Is())
	{
		Titan_PrintToChat(client, "Players hire each other on the Idle server only. Type %s!hop%s to get there.",
			TITAN_COLOR_GOLD, TITAN_COLOR_DEFAULT);
		return;
	}
	if (!g_Loaded)
	{
		Titan_PrintToChat(client, "The farm market is still loading. Try again in a few seconds.");
		Board_Poll();
		return;
	}
	if (Hire_JobOf(client) != -1)
	{
		Menu_ShowJob(client);
		return;
	}
	int own = Hire_OfferOf(client);
	int others = g_OfferCount - (own == -1 ? 0 : 1);
	char label[64];
	Menu menu = new Menu(Menu_HomeHandler);
	Titan_MenuTitle(menu, "Farm Market\nHire a player to stand still\nwhile you level a weapon.");
	FormatEx(label, sizeof(label), "Offers (%d)", others);
	menu.AddItem("offers", label, others > 0 ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	menu.AddItem("target", "I stand as a target");
	menu.AddItem("hirer", "I need a target");
	if (own != -1)
	{
		menu.AddItem("close", "Take my offer down");
	}
	else if (s_LastOffer[client].price > 0)
	{
		FormatEx(label, sizeof(label), "Again: %s, %d gems, %d-%dm", s_LastOffer[client].asTarget ? "stand" : "hire",
			s_LastOffer[client].price, s_LastOffer[client].minMinutes, s_LastOffer[client].maxMinutes);
		menu.AddItem("again", label);
	}
	menu.AddItem("rules", "How it works");
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_HomeHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(param, info, sizeof(info));
		Menu_ResetClient(client);
		if (StrEqual(info, "offers"))
		{
			Menu_ShowOffers(client);
		}
		else if (StrEqual(info, "close"))
		{
			Actions_OfferClose(client);
		}
		else if (StrEqual(info, "again"))
		{
			g_Choice[client] = s_LastOffer[client];
			Actions_Offer(client);
		}
		else if (StrEqual(info, "rules"))
		{
			Menu_ShowRules(client);
		}
		else
		{
			g_Choice[client].asTarget = StrEqual(info, "target");
			Menu_ShowPrices(client);
		}
	}
	return 0;
}

static void Menu_ShowRules(int client)
{
	char text[320];
	FormatEx(text, sizeof(text), "Titan holds the gems of a job.\nFull minutes worked go to the\ntarget minus %d%%, the rest back.\nThe clock needs both of you here,\non opposite teams, the target in\nplace. If one leaves, there are\n5 minutes to come back.\nGems a target earns are for\nspending here, not to withdraw.", g_FeePercent);
	Panel panel = TitanMenu_Page("Farm Market -> How it works");
	panel.DrawText(text);
	TitanMenu_PageEnd(panel, true, false);
	panel.Send(client, Menu_RulesHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Menu_RulesHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action == MenuAction_Select && key == TITAN_MENU_KEY_BACK)
	{
		Menu_Open(client);
	}
	return 0;
}

static void Menu_ShowOffers(int client)
{
	int own = Hire_OfferOf(client);
	char label[96], name[HIRE_NAME_LEN];
	Menu menu = new Menu(Menu_OffersHandler);
	Titan_MenuTitle(menu, "Farm Market -> Offers\nPrices are gems per minute.");
	for (int i = 0; i < g_OfferCount; i++)
	{
		if (i != own)
		{
			TitanMenu_Fit(name, sizeof(name), g_Offers[i].name, 14);
			FormatEx(label, sizeof(label), "%s %s, %d", name, g_Offers[i].standsAsTarget ? "stands" : "hires", g_Offers[i].price);
			menu.AddItem(g_Offers[i].id, label);
		}
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No offers right now", ITEMDRAW_DISABLED);
	}
	Menu_DisplayPage(menu, client, s_Pages[client].offers);
}

public int Menu_OffersHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Menu_Open(client);
	}
	else if (action == MenuAction_Select)
	{
		char offerId[HIRE_ID_LEN];
		menu.GetItem(param, offerId, sizeof(offerId));
		s_Pages[client].offers = menu.Selection;
		s_Pages[client].minutes = 0;
		Menu_ShowOffer(client, offerId);
	}
	return 0;
}

/** The note of an offer on lines of its own, or nothing. */
static void Menu_NoteText(int offer, char[] out, int maxlen)
{
	out[0] = '\0';
	if (g_Offers[offer].note[0] != '\0')
	{
		FormatEx(out, maxlen, "\n%s", g_Offers[offer].note);
		Titan_WrapText(out[1], out[1], maxlen - 1, TITAN_MENU_WIDTH);
	}
}

/** One offer: who, the price and the note, then for how long. One with a fixed time has nothing to pick. */
static void Menu_ShowOffer(int client, const char[] offerId)
{
	int offer = Hire_FindOffer(offerId);
	if (offer == -1)
	{
		Titan_PrintToChat(client, "This offer is gone.");
		Menu_ShowOffers(client);
		return;
	}
	strcopy(g_Choice[client].offerId, HIRE_ID_LEN, offerId);
	strcopy(g_Choice[client].name, HIRE_NAME_LEN, g_Offers[offer].name);
	g_Choice[client].asTarget = !g_Offers[offer].standsAsTarget;
	g_Choice[client].price = g_Offers[offer].price;
	g_Choice[client].minMinutes = g_Offers[offer].minMinutes;
	g_Choice[client].maxMinutes = g_Offers[offer].maxMinutes;
	g_Choice[client].feePercent = g_FeePercent;
	if (g_Choice[client].minMinutes == g_Choice[client].maxMinutes)
	{
		g_Choice[client].minutes = g_Choice[client].minMinutes;
		Menu_ShowConfirm(client);
		return;
	}

	char name[HIRE_NAME_LEN], note[HIRE_NOTE_LEN * 2];
	TitanMenu_Fit(name, sizeof(name), g_Offers[offer].name, 17);
	Menu_NoteText(offer, note, sizeof(note));
	Menu menu = new Menu(Menu_OfferHandler);
	Titan_MenuTitle(menu, "Farm Market -> %s\n%s\n%d %s a minute, reputation %d%s\nFor how long?",
		name, g_Offers[offer].standsAsTarget ? "Stands as a target" : "Needs a target",
		g_Offers[offer].price, g_Offers[offer].price == 1 ? "gem" : "gems", g_Offers[offer].reputation, note);
	int shortest = g_Offers[offer].minMinutes;
	int longest = g_Offers[offer].maxMinutes;
	Menu_AddTime(menu, shortest);
	for (int i = 0; i < sizeof(MENU_MINUTES); i++)
	{
		if (MENU_MINUTES[i] > shortest && MENU_MINUTES[i] < longest)
		{
			Menu_AddTime(menu, MENU_MINUTES[i]);
		}
	}
	if (longest > shortest)
	{
		Menu_AddTime(menu, longest);
	}
	Menu_DisplayPage(menu, client, s_Pages[client].minutes);
}

static void Menu_AddTime(Menu menu, int minutes)
{
	char info[8], label[32];
	IntToString(minutes, info, sizeof(info));
	FormatEx(label, sizeof(label), "%d %s", minutes, minutes == 1 ? "minute" : "minutes");
	menu.AddItem(info, label);
}

/** The number behind a menu item. */
static int Menu_Number(Menu menu, int param)
{
	char info[8];
	menu.GetItem(param, info, sizeof(info));
	return StringToInt(info);
}

public int Menu_OfferHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Menu_ShowOffers(client);
	}
	else if (action == MenuAction_Select)
	{
		g_Choice[client].minutes = Menu_Number(menu, param);
		s_Pages[client].minutes = menu.Selection;
		Menu_ShowConfirm(client);
	}
	return 0;
}

/** Price, fee and rules in a few short lines, the same before every yes. */
void Menu_Terms(int minutes, int price, int feePercent, bool asTarget, char[] out, int maxlen)
{
	int total = minutes * price;
	int paid = Hire_Payout(minutes, price, feePercent);
	FormatEx(out, maxlen, "%d min at %d gems: %d gems\nFee %d%%: %d, target gets %d\n%s\nOnly full minutes worked are\npaid, the rest goes back.",
		minutes, price, total, feePercent, total - paid, paid,
		asTarget ? "You stand in the enemy spawn." : "Titan holds your gems.");
}

static void Menu_ShowConfirm(int client)
{
	char terms[256], name[HIRE_NAME_LEN];
	TitanMenu_Fit(name, sizeof(name), g_Choice[client].name, 17);
	Menu_Terms(g_Choice[client].minutes, g_Choice[client].price, g_Choice[client].feePercent, g_Choice[client].asTarget,
		terms, sizeof(terms));
	// With a fixed time this is the first screen of the offer: who it is belongs here.
	char about[HIRE_NOTE_LEN * 2 + 24], note[HIRE_NOTE_LEN * 2];
	int offer = Hire_FindOffer(g_Choice[client].offerId);
	if (offer != -1 && g_Choice[client].minMinutes == g_Choice[client].maxMinutes)
	{
		Menu_NoteText(offer, note, sizeof(note));
		FormatEx(about, sizeof(about), "Reputation %d%s\n", g_Offers[offer].reputation, note);
	}
	Menu menu = new Menu(Menu_ConfirmHandler);
	Titan_MenuTitle(menu, "Farm Market -> %s\n%s%s", name, about, terms);
	menu.AddItem("ask", g_Choice[client].asTarget ? "Offer to stand" : "Ask to hire");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_ConfirmHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		if (g_Choice[client].minMinutes == g_Choice[client].maxMinutes)
		{
			Menu_ShowOffers(client);
			return 0;
		}
		char offerId[HIRE_ID_LEN];
		strcopy(offerId, sizeof(offerId), g_Choice[client].offerId);
		Menu_ShowOffer(client, offerId);
	}
	else if (action == MenuAction_Select)
	{
		Actions_Ask(client);
	}
	return 0;
}

// ---- an offer of one's own --------------------------------------------------

static void Menu_ShowPrices(int client)
{
	char info[8], label[32];
	Menu menu = new Menu(Menu_PriceHandler);
	Titan_MenuTitle(menu, "Farm Market -> %s\nGems for one minute?\nAny price: titan.tf/hire",
		g_Choice[client].asTarget ? "I stand as a target" : "I need a target");
	for (int i = 0; i < sizeof(MENU_PRICES); i++)
	{
		IntToString(MENU_PRICES[i], info, sizeof(info));
		FormatEx(label, sizeof(label), "%d gems", MENU_PRICES[i]);
		menu.AddItem(info, label);
	}
	Menu_DisplayPage(menu, client, s_Pages[client].prices);
}

public int Menu_PriceHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Menu_Open(client);
	}
	else if (action == MenuAction_Select)
	{
		g_Choice[client].price = Menu_Number(menu, param);
		s_Pages[client].prices = menu.Selection;
		s_Pages[client].shortest = 0;
		Menu_ShowTimes(client, false);
	}
	return 0;
}

/** The shortest time first, then the longest from there on. */
static void Menu_ShowTimes(int client, bool longest)
{
	int from = longest ? g_Choice[client].minMinutes : HIRE_MIN_MINUTES;
	MenuHandler handler = Menu_ShortestHandler;
	if (longest)
	{
		handler = Menu_LongestHandler;
	}
	Menu menu = new Menu(handler);
	Titan_MenuTitle(menu, "Farm Market -> Your offer\n%s", longest ? "The longest time?" : "The shortest time?");
	for (int i = 0; i < sizeof(MENU_MINUTES); i++)
	{
		if (MENU_MINUTES[i] >= from && MENU_MINUTES[i] <= HIRE_MAX_MINUTES)
		{
			Menu_AddTime(menu, MENU_MINUTES[i]);
		}
	}
	Menu_DisplayPage(menu, client, longest ? 0 : s_Pages[client].shortest);
}

public int Menu_ShortestHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Menu_ShowPrices(client);
	}
	else if (action == MenuAction_Select)
	{
		g_Choice[client].minMinutes = Menu_Number(menu, param);
		s_Pages[client].shortest = menu.Selection;
		Menu_ShowTimes(client, true);
	}
	return 0;
}

public int Menu_LongestHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack)
	{
		Menu_ShowTimes(client, false);
	}
	else if (action == MenuAction_Select)
	{
		g_Choice[client].maxMinutes = Menu_Number(menu, param);
		Actions_Offer(client);
	}
	return 0;
}
