// titan-chat: built-in weddings (#764), commands and menus.
//   !marry / !propose [name]      propose (a player menu without a name)
//   !proposals                    proposals to you (Accept / Decline) and your own (Cancel)
//   !accept / !decline <name>     answer a proposal by name
//   !revoke / !cancelproposal     take back your proposal
//   !divorce                      divorce, after a confirm menu
//   !couple                       your couple: partner, score, time together, rank
//   !couples                      the top couples board (couples_board.sp)
// Menus that show proposals or the couple read the state fresh first. A menu
// opened from !couple has a Back to it.

#define COUPLE_COMMAND_COOLDOWN 1.0

static float g_fCoupleLast[MAXPLAYERS + 1];
static bool g_bCoupleBack[MAXPLAYERS + 1]; // the open menu came from !couple
static char g_sCouplePickId[MAXPLAYERS + 1][COUPLE_ID];
static char g_sCouplePickName[MAXPLAYERS + 1][COUPLE_NAME];

void CouplesMenus_Init()
{
	RegConsoleCmd("sm_marry", Command_CoupleMarry, "Propose to a player: sm_marry [name]");
	RegConsoleCmd("sm_propose", Command_CoupleMarry, "Propose to a player: sm_marry [name]");
	RegConsoleCmd("sm_proposals", Command_CoupleProposals, "Your marriage proposals");
	RegConsoleCmd("sm_accept", Command_CoupleAccept, "Accept a marriage proposal: sm_accept [name]");
	RegConsoleCmd("sm_decline", Command_CoupleDecline, "Decline a marriage proposal: sm_decline [name]");
	RegConsoleCmd("sm_revoke", Command_CoupleRevoke, "Take back your marriage proposal");
	RegConsoleCmd("sm_cancelproposal", Command_CoupleRevoke, "Take back your marriage proposal");
	RegConsoleCmd("sm_divorce", Command_CoupleDivorce, "Divorce your partner");
	RegConsoleCmd("sm_couple", Command_CoupleShow, "Your couple: partner, score, time together, rank");
}

void CouplesMenus_OnDisconnect(int client)
{
	g_fCoupleLast[client] = 0.0;
	g_bCoupleBack[client] = false;
	g_sCouplePickId[client][0] = '\0';
	g_sCouplePickName[client][0] = '\0';
}

/** At the start of every command. False (and a reply) while the player asked less than a second ago. */
static bool Couples_Ready(int client)
{
	if (!Chat_IsHuman(client))
	{
		return false;
	}
	float now = GetEngineTime();
	if (g_fCoupleLast[client] > 0.0 && now - g_fCoupleLast[client] < COUPLE_COMMAND_COOLDOWN)
	{
		Chat_Reply(client, "Please wait a moment.");
		return false;
	}
	g_fCoupleLast[client] = now;
	g_bCoupleBack[client] = false;
	return true;
}

public Action Command_CoupleMarry(int client, int args)
{
	if (!Couples_Ready(client))
	{
		return Plugin_Handled;
	}
	if (args < 1)
	{
		CouplesMenus_ShowPicker(client);
		return Plugin_Handled;
	}
	char pattern[MAX_NAME_LENGTH];
	GetCmdArgString(pattern, sizeof(pattern));
	StripQuotes(pattern);
	TrimString(pattern);
	int target = Chat_FindTarget(pattern);
	if (target == 0)
	{
		CouplesMenus_ShowPicker(client, pattern);
		return Plugin_Handled;
	}
	Couples_Propose(client, target);
	return Plugin_Handled;
}

public Action Command_CoupleProposals(int client, int args)
{
	if (Couples_Ready(client))
	{
		Couples_Fetch(client, COUPLE_AFTER_PROPOSALS);
	}
	return Plugin_Handled;
}

public Action Command_CoupleAccept(int client, int args)
{
	Couples_Answer(client, COUPLE_AFTER_ACCEPT);
	return Plugin_Handled;
}

public Action Command_CoupleDecline(int client, int args)
{
	Couples_Answer(client, COUPLE_AFTER_DECLINE);
	return Plugin_Handled;
}

static void Couples_Answer(int client, int after)
{
	if (!Couples_Ready(client))
	{
		return;
	}
	if (GetCmdArgs() < 1)
	{
		Couples_Fetch(client, COUPLE_AFTER_PROPOSALS);
		return;
	}
	GetCmdArgString(g_sCouplePattern[client], sizeof(g_sCouplePattern[]));
	StripQuotes(g_sCouplePattern[client]);
	TrimString(g_sCouplePattern[client]);
	Couples_Fetch(client, after);
}

public Action Command_CoupleRevoke(int client, int args)
{
	if (Couples_Ready(client))
	{
		Couples_Emit(client, COUPLE_EV_CANCEL, g_Couple[client].outgoingId, g_Couple[client].outgoingName);
	}
	return Plugin_Handled;
}

public Action Command_CoupleDivorce(int client, int args)
{
	if (Couples_Ready(client))
	{
		Couples_Fetch(client, COUPLE_AFTER_DIVORCE);
	}
	return Plugin_Handled;
}

public Action Command_CoupleShow(int client, int args)
{
	if (Couples_Ready(client))
	{
		Couples_Fetch(client, COUPLE_AFTER_COUPLE);
	}
	return Plugin_Handled;
}

/** A fresh state arrived for a command (couples.sp): open its menu or send its answer. */
void CouplesMenus_After(int client, int after)
{
	switch (after)
	{
		case COUPLE_AFTER_COUPLE: CouplesMenus_ShowCouple(client);
		case COUPLE_AFTER_PROPOSALS: CouplesMenus_ShowProposals(client);
		case COUPLE_AFTER_DIVORCE: CouplesMenus_ShowDivorce(client);
		case COUPLE_AFTER_ACCEPT, COUPLE_AFTER_DECLINE: Couples_AnswerByName(client, after == COUPLE_AFTER_ACCEPT);
		case COUPLE_AFTER_MARRY:
		{
			if (g_Couple[client].married)
			{
				Chat_Reply(client, "You are already married. Type %s!couple%s to see your couple.", C_BLUE, C_WHITE);
				return;
			}
			CouplesMenus_ShowPicker(client, g_sCouplePattern[client]);
		}
	}
}

static void Couples_AnswerByName(int client, bool accept)
{
	int found = -1, count = 0;
	bool exact = false; // a name typed in full wins over names that contain it (#4254)
	for (int i = 0; i < g_Couple[client].incoming; i++)
	{
		bool same = StrEqual(g_sCoupleInName[client][i], g_sCouplePattern[client], false);
		if (!same && (exact || StrContains(g_sCoupleInName[client][i], g_sCouplePattern[client], false) == -1))
		{
			continue;
		}
		count = same && !exact ? 1 : count + 1;
		exact = exact || same;
		found = i;
	}
	if (count != 1)
	{
		Chat_Reply(client, count == 0 ? "You have no proposal from \"%s\". Type %s!proposals%s to see yours."
			: "Several proposals match \"%s\". Type %s!proposals%s to pick one.", g_sCouplePattern[client], C_BLUE, C_WHITE);
		return;
	}
	Couples_Emit(client, accept ? COUPLE_EV_ACCEPT : COUPLE_EV_DECLINE, g_sCoupleInId[client][found], g_sCoupleInName[client][found]);
}

/** The website says whether one of them is married: a divorce elsewhere is not known here (#6517). */
void Couples_Propose(int client, int target)
{
	char targetId[COUPLE_ID], name[CHAT_MAX_FORMATTED], plain[COUPLE_NAME];
	if (target == client)
	{
		Chat_Reply(client, "You cannot marry yourself.");
		return;
	}
	if (!Chat_IsHuman(target))
	{
		Chat_Reply(client, "You can only propose to a player.");
		return;
	}
	Format_Name(target, name, sizeof(name));
	StrCat(name, sizeof(name), C_WHITE);
	if (!g_bApi || !TitanAPI_IsPlayerLoaded(target) || !TitanAPI_GetSteamId64(target, targetId, sizeof(targetId)))
	{
		Titan_PrintPlain(client, "%s is still loading. Try again in a moment.", name);
		return;
	}
	GetClientName(target, plain, sizeof(plain));
	Couples_Emit(client, COUPLE_EV_PROPOSE, targetId, plain);
}

/** The players here to propose to; `typed`: only those with it in their name, everyone when nobody has. */
void CouplesMenus_ShowPicker(int client, const char[] typed = "")
{
	if (g_Couple[client].married)
	{
		strcopy(g_sCouplePattern[client], sizeof(g_sCouplePattern[]), typed);
		Couples_Fetch(client, COUPLE_AFTER_MARRY);
		return;
	}
	Menu menu = new Menu(Menu_CouplePicker);
	Titan_MenuTitle(menu, "Propose to%s%s\n \n", typed[0] != '\0' ? " -> " : "", typed);
	char info[16], name[MAX_NAME_LENGTH], mark[16], label[MAX_NAME_LENGTH + 16], id[COUPLE_ID];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i == client || !Chat_IsHuman(i))
		{
			continue;
		}
		IntToString(GetClientUserId(i), info, sizeof(info));
		GetClientName(i, name, sizeof(name));
		if (typed[0] != '\0' && StrContains(name, typed, false) == -1)
		{
			continue;
		}
		bool proposed = g_bApi && TitanAPI_GetSteamId64(i, id, sizeof(id)) && StrEqual(id, g_Couple[client].outgoingId);
		mark[0] = '\0';
		if (proposed || g_Couple[i].married)
		{
			strcopy(mark, sizeof(mark), proposed ? " (proposed)" : " (married)");
		}
		TitanMenu_Fit(label, sizeof(label), name, TITAN_MENU_WIDTH - strlen(mark));
		StrCat(label, sizeof(label), mark);
		menu.AddItem(info, label, proposed ? ITEMDRAW_DISABLED : ITEMDRAW_DEFAULT);
	}
	if (menu.ItemCount == 0 && typed[0] != '\0')
	{
		delete menu;
		Chat_Reply(client, "Nobody here is called \"%s\".", typed);
		CouplesMenus_ShowPicker(client);
		return;
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "Nobody here to propose to", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = g_bCoupleBack[client];
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_CouplePicker(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(item, info, sizeof(info));
		int target = GetClientOfUserId(StringToInt(info));
		if (target == 0)
		{
			Chat_Reply(client, "That player has left.");
		}
		else
		{
			Couples_Propose(client, target);
		}
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		CouplesMenus_ShowCouple(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

void CouplesMenus_ShowProposals(int client)
{
	Menu menu = new Menu(Menu_CoupleProposals);
	Titan_MenuTitle(menu, g_Couple[client].married ? "Proposals\n \nYou are married: divorce before you accept.\n \n" : "Proposals\n \n");
	char info[COUPLE_ID + 2], text[COUPLE_NAME + 32], label[COUPLE_NAME + 32];
	for (int i = 0; i < g_Couple[client].incoming; i++)
	{
		Format(info, sizeof(info), "i%s", g_sCoupleInId[client][i]);
		Format(text, sizeof(text), "From %s", g_sCoupleInName[client][i]);
		TitanMenu_Fit(label, sizeof(label), text);
		menu.AddItem(info, label);
	}
	if (g_Couple[client].outgoingId[0] != '\0')
	{
		Format(text, sizeof(text), "Cancel proposal to %s", g_Couple[client].outgoingName);
		TitanMenu_Fit(label, sizeof(label), text);
		menu.AddItem("o", label);
	}
	if (menu.ItemCount == 0)
	{
		menu.AddItem("", "No proposals yet. Try !marry", ITEMDRAW_DISABLED);
	}
	menu.ExitBackButton = g_bCoupleBack[client];
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_CoupleProposals(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		char info[COUPLE_ID + 2];
		menu.GetItem(item, info, sizeof(info));
		if (info[0] == 'o')
		{
			Couples_Emit(client, COUPLE_EV_CANCEL, g_Couple[client].outgoingId, g_Couple[client].outgoingName);
			CouplesMenus_AfterAnswer(client, "");
		}
		else if (info[0] == 'i')
		{
			strcopy(g_sCouplePickId[client], sizeof(g_sCouplePickId[]), info[1]);
			Couples_IncomingName(client, g_sCouplePickId[client], g_sCouplePickName[client], sizeof(g_sCouplePickName[]));
			CouplesMenus_ShowAnswer(client);
		}
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		CouplesMenus_ShowCouple(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/** A declined or cancelled proposal: the ones that are left. */
static void CouplesMenus_AfterAnswer(int client, const char[] steamId)
{
	Couples_DropProposal(client, steamId);
	if (g_Couple[client].incoming > 0 || g_Couple[client].outgoingId[0] != '\0')
	{
		CouplesMenus_ShowProposals(client);
	}
	else if (g_bCoupleBack[client])
	{
		CouplesMenus_ShowCouple(client);
	}
}

static void CouplesMenus_ShowAnswer(int client)
{
	Menu menu = new Menu(Menu_CoupleAnswer);
	Titan_MenuTitle(menu, "Proposal from %s\n \n", g_sCouplePickName[client]);
	menu.AddItem("accept", "Accept");
	menu.AddItem("decline", "Decline");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_CoupleAnswer(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		Couples_Emit(client, StrEqual(info, "accept") ? COUPLE_EV_ACCEPT : COUPLE_EV_DECLINE,
			g_sCouplePickId[client], g_sCouplePickName[client]);
		if (StrEqual(info, "decline"))
		{
			CouplesMenus_AfterAnswer(client, g_sCouplePickId[client]);
		}
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		CouplesMenus_ShowProposals(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

void CouplesMenus_ShowDivorce(int client)
{
	if (!g_Couple[client].married)
	{
		Chat_Reply(client, "You are not married.");
		return;
	}
	Menu menu = new Menu(Menu_CoupleDivorce);
	Titan_MenuTitle(menu, "Divorce %s?\n \nYour couple score and time together are lost.\n \n", g_Couple[client].partnerName);
	menu.AddItem("yes", "Yes, divorce");
	menu.AddItem("no", "No");
	menu.ExitBackButton = g_bCoupleBack[client];
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_CoupleDivorce(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		char info[4];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, "yes"))
		{
			Couples_Emit(client, COUPLE_EV_DIVORCE, g_Couple[client].partnerId, g_Couple[client].partnerName);
		}
		else if (g_bCoupleBack[client])
		{
			CouplesMenus_ShowCouple(client);
		}
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		CouplesMenus_ShowCouple(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

void CouplesMenus_ShowCouple(int client)
{
	Menu menu = new Menu(Menu_CoupleShow);
	char proposals[32];
	if (g_Couple[client].married)
	{
		char since[32], score[16], hours[24], zone[16];
		// The wedding day in the player's own time zone (#960).
		int year, month, day, hour, minute, weekday;
		int offset = Titan_PlayerZone(client, zone, sizeof(zone));
		Titan_UtcParts(g_Couple[client].since + offset, year, month, day, hour, minute, weekday);
		Format(since, sizeof(since), "%d %s %d", day, g_sTitanUtcMonths[month - 1], year);
		Titan_FormatNumber(g_Couple[client].score + Couples_Pending(client, COUPLE_COUNTER_SCORE), score, sizeof(score));
		Couples_Hours(g_Couple[client].seconds + Couples_Pending(client, COUPLE_COUNTER_SECONDS), hours, sizeof(hours));
		Titan_MenuTitle(menu, "Your Couple\nPartner: %s\nMarried since: %s\nScore: %s\nTime together: %s\nRank: #%d\n \n",
			g_Couple[client].partnerName, since, score, hours, g_Couple[client].rank);
		menu.AddItem("board", "Top couples");
		menu.AddItem("divorce", "Divorce");
	}
	else
	{
		Titan_MenuTitle(menu, "Your Couple\nYou are not married.\n \n");
		menu.AddItem("marry", "Propose to a player");
		Format(proposals, sizeof(proposals), "Proposals (%d)", g_Couple[client].incoming);
		menu.AddItem("proposals", proposals);
		menu.AddItem("board", "Top couples");
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_CoupleShow(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(item, info, sizeof(info));
		g_bCoupleBack[client] = true;
		if (StrEqual(info, "board"))
		{
			CouplesBoard_Open(client, true);
		}
		else if (StrEqual(info, "divorce"))
		{
			CouplesMenus_ShowDivorce(client);
		}
		else if (StrEqual(info, "marry"))
		{
			CouplesMenus_ShowPicker(client);
		}
		else if (StrEqual(info, "proposals"))
		{
			CouplesMenus_ShowProposals(client);
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}
