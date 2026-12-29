// titan-quests: "Report a problem" on the page of a daily contract (legacy
// titan/quest/report.sp). The next chat line of the player is the report (#2029):
// titan-chat catches it, so nobody else sees it. Without titan-chat, and for the
// habit, !rq <message> sends one too. The report is a queued event: nothing waits
// on the backend (#41).

#define REPORT_PROMPT_TIME 60

static bool s_bWaiting[MAXPLAYERS + 1]; // the next chat line is the report
static bool s_bOpen[MAXPLAYERS + 1];    // "Waiting for input..." is on their screen

void Report_Init()
{
	RegConsoleCmd("sm_rq", Command_ReportQuest, "Report the contract chosen in the !mycontracts menu: !rq <message>");
	RegConsoleCmd("sm_cqr", Command_ReportQuestCancel, "Cancel the report of a contract you started in the !mycontracts menu.");
}

void Report_ResetClient(int client)
{
	s_bWaiting[client] = false;
	s_bOpen[client] = false;
}

/** Give the chat back to the player. */
static void Report_Stop(int client)
{
	if (s_bWaiting[client])
	{
		s_bWaiting[client] = false;
		TitanChat_CancelCapture(client);
	}
}

/** The same, and close the menu that waits. */
static void Report_Close(int client)
{
	Report_Stop(client);
	if (s_bOpen[client])
	{
		s_bOpen[client] = false;
		CancelClientMenu(client);
	}
}

/** The slot of the contract being reported, -1 when it is gone. */
static int Report_Slot(int client)
{
	for (int slot = 0; slot < QUESTS_MAX; slot++)
	{
		int index = Quest_Index(client, slot);
		if (g_Quest[index].used && StrEqual(g_Quest[index].questId, g_sReportQuest[client]))
		{
			return slot;
		}
	}
	return -1;
}

void Report_Begin(int client, int slot)
{
	int index = Quest_Index(client, slot);
	if (!g_Quest[index].used)
	{
		return;
	}
	Report_Close(client);
	strcopy(g_sReportQuest[client], QUEST_ID_LEN, g_Quest[index].questId);
	if (!LibraryExists("titan-chat")
		|| !TitanChat_CaptureInput(client, Report_OnInput, GetClientUserId(client), float(REPORT_PROMPT_TIME)))
	{
		Titan_PrintToChat(client, "Say what is wrong with this contract, such as: !rq It does not count my kills");
		return;
	}
	s_bWaiting[client] = true;
	Titan_PrintToChat(client, "Waiting for input... type in chat what is wrong with this contract.");
	Menu menu = new Menu(Report_Handler);
	TitanMenu_SetTitle(menu, "Daily contracts -> Report", "Waiting for input...\nType in chat what is wrong.");
	menu.AddItem("", "Cancel");
	menu.ExitBackButton = true;
	s_bOpen[client] = menu.Display(client, REPORT_PROMPT_TIME);
}

public int Report_Handler(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action != MenuAction_Select && action != MenuAction_Cancel)
	{
		return 0;
	}
	s_bOpen[client] = false;
	if (action == MenuAction_Select || item == MenuCancel_ExitBack)
	{
		Report_Stop(client);
		Menu_ShowActions(client, Report_Slot(client));
	}
	else if (item == MenuCancel_Exit)
	{
		Report_Stop(client);
	}
	return 0;
}

/** The chat line, "" when none came in time. */
public void Report_OnInput(int client, const char[] text, any userid)
{
	if (client == 0 || GetClientUserId(client) != userid || !s_bWaiting[client])
	{
		return;
	}
	s_bWaiting[client] = false;
	if (!QL_IsHuman(client))
	{
		return;
	}
	Report_Close(client);
	char message[256];
	strcopy(message, sizeof(message), text);
	TrimString(message);
	if (strncmp(message, "!rq ", 4, false) == 0 || strncmp(message, "/rq ", 4, false) == 0)
	{
		strcopy(message, sizeof(message), text[FindCharInString(text, ' ') + 1]); // the old way to write one
		TrimString(message);
	}
	if (message[0] == '\0')
	{
		Titan_PrintToChat(client, "Nothing was typed, so nothing is reported.");
		return;
	}
	if (message[0] == '!' || message[0] == '/')
	{
		Titan_PrintToChat(client, "That is a command, so nothing is reported. Type it again to use it.");
		return;
	}
	int slot = Report_Slot(client);
	Report_Send(client, message);
	if (GetClientMenu(client) == MenuSource_None)
	{
		Menu_ShowActions(client, slot);
	}
}

/** Queue the report of g_sReportQuest. */
static void Report_Send(int client, const char[] message)
{
	JSONObject payload = new JSONObject();
	payload.SetString("questId", g_sReportQuest[client]);
	payload.SetString("message", message);
	bool queued = TitanAPI_Emit(client, TITAN_EV_QUESTS_REPORT, payload, TITAN_EV_QUESTS_REPORT_FLAGS);
	delete payload;
	if (!queued)
	{
		Titan_PrintToChat(client, "Contracts are unavailable right now. Please try again later.");
		return;
	}
	g_sReportQuest[client][0] = '\0';
	Titan_PrintToChat(client, "Your report has been submitted.");
}

public Action Command_ReportQuest(int client, int args)
{
	if (!QL_IsHuman(client))
	{
		return Plugin_Handled;
	}
	float started = GetEngineTime();
	if (g_sReportQuest[client][0] == '\0')
	{
		// No contract yet: say how, or the typed message seems to be sent.
		Titan_PrintToChat(client, "Nothing is reported yet. Pick a contract, then \"Report a problem\", then type what is wrong.");
		Menu_ResetPage(client);
		Menu_ShowQuests(client);
		TitanPerf_Log("quest-report", "cache", started);
		return Plugin_Handled;
	}
	char message[256];
	GetCmdArgString(message, sizeof(message));
	StripQuotes(message);
	TrimString(message);
	if (message[0] == '\0')
	{
		Titan_PrintToChat(client, "Your message is empty. Type it after the command, such as: !rq It does not count my kills");
		return Plugin_Handled;
	}
	Report_Close(client);
	Report_Send(client, message);
	TitanPerf_Log("quest-report", "cache", started);
	return Plugin_Handled;
}

public Action Command_ReportQuestCancel(int client, int args)
{
	if (client > 0)
	{
		float started = GetEngineTime();
		bool reporting = g_sReportQuest[client][0] != '\0';
		Report_Close(client);
		g_sReportQuest[client][0] = '\0';
		Titan_PrintToChat(client, reporting ? "Contract reporting has been cancelled." : "You are not reporting a contract.");
		TitanPerf_Log("quest-report-cancel", "cache", started);
	}
	return Plugin_Handled;
}
