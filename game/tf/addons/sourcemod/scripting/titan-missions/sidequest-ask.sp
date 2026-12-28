// titan-missions: the question menu of the quiz (sidequest-quiz.sp, #1588)
// and the memory kinds (sidequest-quick.sp, #1370): one question, up to seven
// answers in a random order, for every human on RED or BLU, whichever team was
// drawn. One chance each, in the menu or by typing the answer in chat; the
// first right answer wins it for that player's team, and teammates who were
// right before the contract ends are paid too; with one team playing everyone
// who is right is paid (sidequest-coop.sp, #1663). Only an answer or closing the
// menu uses up the chance: when another menu took its place, it comes back.
// The question comes by itself, so it is a panel on 7 and 0 first: 1 to 6 are
// weapon keys. Key 7 opens the menu with the answers.

#define SQ_ASK_MOST 7
#define SQ_ASK_TEXT 128
#define SQ_ASK_KEY_ANSWERS 7

static Menu s_hSqAsk;
static char s_sSqAsk[SQ_ASK_MOST][SQ_ASK_TEXT]; // the right answer first, as added
static int s_iSqAskCount;
static bool s_bSqAskDone[MAXPLAYERS + 1];
static char s_sSqAskTitle[400];
static bool s_bSqAskPanel[MAXPLAYERS + 1];   // the panel is on this player's screen
static bool s_bSqAskAnswers[MAXPLAYERS + 1]; // pressed 7: from now on the menu itself
static bool s_bSqAskMenu[MAXPLAYERS + 1];    // that menu is on this player's screen

/** Closes the menu for everyone and forgets the question. */
void SideQuestAsk_Clear()
{
	delete s_hSqAsk;
	s_iSqAskCount = 0;
	for (int client = 0; client <= MaxClients; client++)
	{
		bool panel = s_bSqAskPanel[client];
		SideQuestAsk_OnClientDisconnect(client);
		if (panel && client > 0 && IsClientInGame(client))
		{
			CancelClientMenu(client);
		}
	}
}

/** The question for one player: the panel, or the answers after their key 7. */
static void SideQuestAsk_Show(int client, int seconds)
{
	if (s_bSqAskAnswers[client])
	{
		s_bSqAskMenu[client] = s_hSqAsk.Display(client, seconds);
		return;
	}
	Panel panel = new Panel();
	Titan_PanelTitle(panel, s_sSqAskTitle);
	panel.DrawText(" ");
	panel.CurrentKey = SQ_ASK_KEY_ANSWERS;
	panel.DrawItem("Show the answers");
	TitanMenu_PageEnd(panel, false, false);
	s_bSqAskPanel[client] = panel.Send(client, SideQuestAsk_PanelHandler, seconds);
	delete panel;
}

public int SideQuestAsk_PanelHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select && action != MenuAction_Cancel)
	{
		return 0;
	}
	s_bSqAskPanel[client] = false;
	if (s_hSqAsk == null || s_bSqAskDone[client])
	{
		return 0;
	}
	int left = SideQuest_Left();
	if (action == MenuAction_Select && key == SQ_ASK_KEY_ANSWERS && left > 0)
	{
		s_bSqAskAnswers[client] = true;
		SideQuestAsk_Show(client, left);
	}
	else if (action == MenuAction_Select || key == MenuCancel_Timeout)
	{
		s_bSqAskDone[client] = true; // closed, as in the menu
	}
	return 0;
}

/** One more answer; the first one added is the right one. */
void SideQuestAsk_Add(const char[] text)
{
	if (s_iSqAskCount < SQ_ASK_MOST && text[0] != '\0')
	{
		strcopy(s_sSqAsk[s_iSqAskCount++], SQ_ASK_TEXT, text);
	}
}

/** `text` is one of the answers added so far. */
bool SideQuestAsk_Has(const char[] text)
{
	for (int i = 0; i < s_iSqAskCount; i++)
	{
		if (StrEqual(s_sSqAsk[i], text, false))
		{
			return true;
		}
	}
	return false;
}

/**
 * Shows `question` with the answers added, shuffled, for `seconds`. Who has a menu open keeps it (#3423): SideQuestAsk_Tick
 * shows the question when that one is closed, and the answer can be typed in chat all the time.
 */
void SideQuestAsk_Open(const char[] question, int seconds)
{
	int order[SQ_ASK_MOST];
	for (int i = 0; i < s_iSqAskCount; i++)
	{
		int at = GetRandomInt(0, i);
		order[i] = order[at];
		order[at] = i;
	}
	char title[400] = "";
	Titan_Wrap(question, title, sizeof(title), 44, 6);
	s_hSqAsk = new Menu(SideQuestAsk_Handler);
	FormatEx(s_sSqAskTitle, sizeof(s_sSqAskTitle), "Team Contract\n \n%s", title);
	Titan_MenuTitle(s_hSqAsk, "%s", s_sSqAskTitle);
	for (int i = 0; i < s_iSqAskCount; i++)
	{
		// "1" marks the right one.
		s_hSqAsk.AddItem(order[i] == 0 ? "1" : "0", s_sSqAsk[order[i]]);
	}
	s_hSqAsk.Pagination = MENU_NO_PAGINATION;
	s_hSqAsk.ExitButton = true;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && SideQuestKills_Team(client) != 0 && GetClientMenu(client) == MenuSource_None)
		{
			SideQuestAsk_Show(client, seconds);
		}
	}
}

/**
 * Every tick while the question is open: shows it again to a player who has
 * not answered and has no menu open (another one took its place, or they
 * joined a team just now). True when everyone has answered or closed it.
 */
bool SideQuestAsk_Tick()
{
	bool done = true;
	int left = SideQuest_Left();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client) || SideQuestKills_Team(client) == 0 || s_bSqAskDone[client])
		{
			continue;
		}
		done = done && TitanAfk_Is(client); // #1957: nobody waits for an AFK player's answer
		// Never 0 seconds: that is a menu without an end.
		if (s_hSqAsk != null && left > 0 && GetClientMenu(client) == MenuSource_None)
		{
			SideQuestAsk_Show(client, left);
		}
	}
	return done;
}

/** The next player in this slot gets the question too. */
void SideQuestAsk_OnClientDisconnect(int client)
{
	s_bSqAskDone[client] = false;
	s_bSqAskPanel[client] = false;
	s_bSqAskAnswers[client] = false;
	s_bSqAskMenu[client] = false;
}

/** The one answer of `client`. */
static void SideQuestAsk_Answer(int client, bool right)
{
	s_bSqAskDone[client] = true;
	if (right)
	{
		SideQuestKills_First(client);
		// Law `win_trivia` (titantf/titan#359): whoever the right answer pays, not after the other team won.
		if (g_iSqKind == SQ_KIND_QUIZ && g_bSqContributor[client])
		{
			Law_Progress(client, 0, LAW_WIN_TRIVIA);
		}
		return;
	}
	Titan_PrintPlain(client, g_bSqRace ? "Not right. Your team can still win it." : "Not right. Everyone who gets it right still earns the reward.");
}

/** A chat line while the question is open: one of its answers counts as picked. */
void SideQuestAsk_OnSay(int client, const char[] text)
{
	if (s_hSqAsk == null || SideQuestKills_Team(client) == 0 || !QL_IsHuman(client) || s_bSqAskDone[client])
	{
		return;
	}
	for (int i = 0; i < s_iSqAskCount; i++)
	{
		if (SideQuest_SameAnswer(text, s_sSqAsk[i]))
		{
			SideQuestAsk_Answer(client, i == 0);
			if (s_bSqAskPanel[client] || s_bSqAskMenu[client]) // another menu stays open (#4290)
			{
				CancelClientMenu(client);
			}
			return;
		}
	}
}

public int SideQuestAsk_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select || action == MenuAction_Cancel)
	{
		s_bSqAskMenu[client] = false;
	}
	// `item` is the reason here. Any other one (another menu came, no room for it) keeps the chance.
	if (action == MenuAction_Cancel && (item == MenuCancel_Exit || item == MenuCancel_Timeout))
	{
		s_bSqAskDone[client] = true;
	}
	// The handle stays ours: one menu for everyone, closed by SideQuestAsk_Clear.
	if (action != MenuAction_Select || menu != s_hSqAsk || s_bSqAskDone[client])
	{
		return 0;
	}
	char right[4];
	menu.GetItem(item, right, sizeof(right));
	SideQuestAsk_Answer(client, right[0] == '1');
	return 0;
}
