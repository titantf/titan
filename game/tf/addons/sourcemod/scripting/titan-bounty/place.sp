// titan-bounty: placing a bounty (legacy Command_PlaceBounty + Command_SetBounty).
// Pick a target on the server, pick an amount ($0.10 – $10,000), confirm:
// `casino.bounty.place` escrows the amount (the target must still be present).
// `!setbounty <amount>` skips the amount menu, before or after the target is
// picked (#2029). Every way ends at the confirm, and that checks the 18+ gate.

#define BOUNTY_MIN_CENTS 10
#define BOUNTY_MAX_CENTS 1000000 // what one player may lose to others in a day

/** With the last amount on top these fill one menu page. */
static const int s_Presets[] = { 10, 100, 500, 1000, 10000, 100000 };

static int s_TargetUserId[MAXPLAYERS + 1];
static int s_Cents[MAXPLAYERS + 1];     // the amount of this bounty (0 = not chosen yet)
static int s_LastCents[MAXPLAYERS + 1]; // the amount of the last one placed (0 = none)
static bool s_Pending[MAXPLAYERS + 1];

void Place_Init()
{
	RegConsoleCmd("sm_setbounty", Command_SetBounty, "Set the bounty reward: !setbounty <amount>");
}

void Place_ResetClient(int client)
{
	s_TargetUserId[client] = 0;
	s_Cents[client] = 0;
	s_LastCents[client] = 0;
	s_Pending[client] = false;
}

/** Who gets the bounty. `cents`: the amount typed before (0 = ask for it next). */
void Place_ShowTargets(int client, int cents = 0)
{
	s_Cents[client] = cents;
	Menu menu = new Menu(Place_TargetHandler);
	if (cents > 0)
	{
		char money[32];
		Titan_FormatCredits(cents, money, sizeof(money));
		Titan_MenuTitle(menu, "Place Bounty: %s\nOn which player?", money);
	}
	else
	{
		Titan_MenuTitle(menu, "Place Bounty\nOn which player?");
	}
	char id[16], name[MAX_NAME_LENGTH], fit[MAX_NAME_LENGTH];
	for (int i = 1; i <= MaxClients; i++)
	{
		// The server refuses bounties on yourself (CANNOT_TARGET_SELF).
		if (i != client && Casino_IsHuman(i))
		{
			IntToString(GetClientUserId(i), id, sizeof(id));
			GetClientName(i, name, sizeof(name));
			TitanMenu_Fit(fit, sizeof(fit), name);
			menu.AddItem(id, fit);
		}
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No other players are here.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Place_TargetHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack && Casino_IsHuman(client))
	{
		Board_Load(client);
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(param, info, sizeof(info));
		s_TargetUserId[client] = StringToInt(info);
		if (s_Cents[client] > 0)
		{
			Place_ShowConfirm(client);
		}
		else
		{
			Place_ShowAmounts(client);
		}
	}
	return 0;
}

/** The chosen target, or 0 after telling the player and opening the list again. */
static int Place_Target(int client)
{
	int target = GetClientOfUserId(s_TargetUserId[client]);
	if (Casino_IsHuman(target))
	{
		return target;
	}
	Casino_Reply(client, "The target has left the server and is no longer valid.");
	Place_ShowTargets(client, s_Cents[client]);
	return 0;
}

static void Place_AddAmount(Menu menu, int cents, const char[] note)
{
	char info[16], money[32], label[64];
	IntToString(cents, info, sizeof(info));
	Titan_FormatCredits(cents, money, sizeof(money));
	FormatEx(label, sizeof(label), "%s%s", money, note);
	menu.AddItem(info, label);
}

/** How much: the last amount first, then the presets the player can pay. */
static void Place_ShowAmounts(int client)
{
	int target = Place_Target(client);
	if (target == 0)
	{
		return;
	}
	int credits = Casino_Credits(client);
	char name[MAX_NAME_LENGTH], fit[MAX_NAME_LENGTH], money[32];
	GetClientName(target, name, sizeof(name));
	TitanMenu_Fit(fit, sizeof(fit), name);
	Titan_FormatCredits(credits, money, sizeof(money));
	Menu menu = new Menu(Place_AmountHandler);
	Titan_MenuTitle(menu, "Bounty on %s\nYou have %s.\nOther amount: type !setbounty 25", fit, money);
	int last = s_LastCents[client];
	if (last > 0 && last <= credits)
	{
		Place_AddAmount(menu, last, " (last time)");
	}
	for (int i = 0; i < sizeof(s_Presets); i++)
	{
		if (s_Presets[i] <= credits && s_Presets[i] != last)
		{
			Place_AddAmount(menu, s_Presets[i], "");
		}
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "You need at least $0.10.", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Place_AmountHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack && Casino_IsHuman(client))
	{
		Place_ShowTargets(client);
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(param, info, sizeof(info));
		s_Cents[client] = StringToInt(info);
		Place_ShowConfirm(client);
	}
	return 0;
}

/** The last step before credits are taken. */
static void Place_ShowConfirm(int client)
{
	int target = Place_Target(client);
	if (target == 0)
	{
		return;
	}
	char name[MAX_NAME_LENGTH], fit[MAX_NAME_LENGTH], money[32];
	GetClientName(target, name, sizeof(name));
	TitanMenu_Fit(fit, sizeof(fit), name);
	Titan_FormatCredits(s_Cents[client], money, sizeof(money));
	Menu menu = new Menu(Place_ConfirmHandler);
	Titan_MenuTitle(menu, "Put %s on this player?\n%s\nThe credits are taken now.", money, fit);
	menu.AddItem("yes", "Yes, place the bounty");
	menu.AddItem("amount", "No, another amount");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Place_ConfirmHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && param == MenuCancel_ExitBack && Casino_IsHuman(client))
	{
		Place_ShowTargets(client, s_Cents[client]);
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(param, info, sizeof(info));
		if (!StrEqual(info, "yes"))
		{
			Place_ShowAmounts(client);
		}
		else if (TitanArcade_CanPlay(client))
		{
			Place_Send(client);
		}
	}
	return 0;
}

public Action Command_SetBounty(int client, int args)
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
	bool hasTarget = Casino_IsHuman(GetClientOfUserId(s_TargetUserId[client]));
	char amount[32];
	GetCmdArgString(amount, sizeof(amount));
	TrimString(amount);
	int cents = 0;
	if (amount[0] == '\0')
	{
		if (hasTarget)
		{
			Place_ShowAmounts(client);
		}
		else
		{
			Place_ShowTargets(client);
		}
	}
	else if (!Casino_ParseCents(amount, cents) || cents < BOUNTY_MIN_CENTS || cents > BOUNTY_MAX_CENTS)
	{
		Casino_Reply(client, "You have entered an invalid amount. Please only enter numerals within $0.10 to $10,000. (eg. !setbounty 99)");
	}
	else if (cents > Casino_Credits(client))
	{
		Casino_Reply(client, "You do not have enough money to do that.");
	}
	else if (hasTarget)
	{
		s_Cents[client] = cents;
		Place_ShowConfirm(client);
	}
	else
	{
		Place_ShowTargets(client, cents); // the typed amount is kept
	}
	return Plugin_Handled;
}

/** The confirmed bounty: s_Cents on s_TargetUserId. The caller checked the 18+ gate. */
static void Place_Send(int client)
{
	int target = Place_Target(client);
	if (target == 0)
	{
		return;
	}
	int cents = s_Cents[client];
	char targetSteamId[32];
	if (cents < BOUNTY_MIN_CENTS || cents > BOUNTY_MAX_CENTS || cents > Casino_Credits(client))
	{
		Casino_Reply(client, "You do not have enough money to do that.");
	}
	else if (s_Pending[client])
	{
		Casino_Reply(client, "Your bounty is being processed…");
	}
	else if (!g_bApi || !TitanAPI_IsOnline() || !TitanAPI_GetSteamId64(target, targetSteamId, sizeof(targetSteamId)))
	{
		Casino_Reply(client, "Bounties are temporarily unavailable. You were not charged.");
	}
	else
	{
		JSONObject payload = new JSONObject();
		payload.SetString("targetSteamId", targetSteamId);
		payload.SetInt("amountCents", cents);
		s_Pending[client] = TitanAPI_Emit(client, TITAN_EV_CASINO_BOUNTY_PLACE, payload, TITAN_EV_CASINO_BOUNTY_PLACE_FLAGS);
		delete payload;
		if (s_Pending[client])
		{
			s_LastCents[client] = cents;
		}
		else
		{
			Casino_Reply(client, "Bounties are temporarily unavailable. You were not charged.");
		}
	}
}

void Place_OnResult(int client, TitanEventStatus status, const char[] code, JSONObject result)
{
	if (client > 0)
	{
		s_Pending[client] = false;
	}
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (client > 0)
		{
			char text[128];
			if (StrEqual(code, "CANNOT_TARGET_SELF"))
			{
				strcopy(text, sizeof(text), "You cannot place a bounty on yourself.");
			}
			else
			{
				Casino_FailureText(status, code, text, sizeof(text));
			}
			Casino_Reply(client, "%s", text);
		}
		return;
	}
	if (result == null || client == 0)
	{
		return;
	}
	char targetSteamId[32], money[24], total[24];
	result.GetString("targetSteamId", targetSteamId, sizeof(targetSteamId));
	int target = Casino_ClientOf(targetSteamId);
	int amount = result.GetInt("amountCents");
	int open = result.GetInt("targetOpenCents");
	Casino_Money(amount, money, sizeof(money));
	Casino_Money(open, total, sizeof(total));
	if (target > 0)
	{
		char name[TITAN_CHAT_NAME_BYTES], targetName[TITAN_CHAT_NAME_BYTES];
		Casino_Name(client, name, sizeof(name));
		Casino_Name(target, targetName, sizeof(targetName));
		Casino_Reply(client, "You have successfully placed a $%s bounty on %s.", money, targetName);
		Casino_ChatAll("%s%s has placed a $%s bounty on %s%s.", name, CASINO_LIGHTYELLOW, money, targetName, CASINO_LIGHTYELLOW);
		if (open > amount)
		{
			Casino_ChatAll("%s%s now has a total bounty reward of $%s.", targetName, CASINO_LIGHTYELLOW, total);
		}
		g_OpenCents[target] = open;
	}
	else
	{
		Casino_Reply(client, "You have successfully placed a $%s bounty.", money);
	}
	Bounty_Law(client, LAW_PLACE_BOUNTY);
}
