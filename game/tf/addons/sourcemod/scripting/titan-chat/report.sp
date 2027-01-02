// titan-chat: in-game bug reports (legacy titan/report.sp, rows 112–114).
// !report (also !r while no player wrote to them, dm.sp) → category menu → the
// player's next chat line, or !reportmsg <text> → immediate `support.report`.
// Text after !report (or !reportmsg before a category is picked) is kept and
// sent when the category is picked. The server creates the ticket + report and
// answers with the ticket URL.

static const char g_sReportReasons[][] =
{
	"General Bug",
	"Website Bug",
	"Map Bug",
	"Server Bug",
	"Gamemode Bug",
	"Item/Loot Bug",
	"Other"
};

#define REPORT_TEXT_LEN 512
/** Seconds the player has to type what went wrong. */
#define REPORT_ASK_SECONDS 90

#define REPORT_PLAYER "player" // menu item: opens !call

static char g_sReportCategory[MAXPLAYERS + 1][32];
static char g_sReportText[MAXPLAYERS + 1][REPORT_TEXT_LEN]; // typed before the category was picked
static bool s_bReportTyping[MAXPLAYERS + 1]; // the next chat line is the report
static bool s_bReportAnswered[MAXPLAYERS + 1]; // OnReportResult told them what became of it

void Report_Init()
{
	RegConsoleCmd("sm_rep", Command_Report, "Report a bug: sm_report [what is wrong]");
	RegConsoleCmd("sm_report", Command_Report, "Report a bug: sm_report [what is wrong]");
	RegConsoleCmd("sm_reports", Command_Report, "Report a bug: sm_report [what is wrong]");
	RegConsoleCmd("sm_reportmsg", Command_ReportMessage, "Explain the bug you reported: sm_reportmsg <text>");
	HookEvent("mvm_begin_wave", Event_ReportAnnounce, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Event_ReportAnnounce, EventHookMode_PostNoCopy);
	// A lost wave too (titantf/titan#603): that is when /voterestart and /wave help most.
	HookEvent("mvm_wave_failed", Event_ReportAnnounce, EventHookMode_PostNoCopy);
}

void Report_OnDisconnect(int client)
{
	s_bReportTyping[client] = false;
	g_sReportCategory[client][0] = '\0';
	g_sReportText[client][0] = '\0';
}

public void Event_ReportAnnounce(Event event, const char[] name, bool dontBroadcast)
{
	// Once per wave end, should two of the events fire together.
	static float last = -10.0;
	float now = GetEngineTime();
	if (now - last < 2.0)
	{
		return;
	}
	last = now;
	PrintToChatAll("%sIf the map or wave is bugged, report it to us by typing %s/report%s into chat.", TITAN_PLAIN, C_BLUE, C_WHITE);
	PrintToChatAll("%s%s/wave (number)%s votes to go to another wave: that ends a ranked run. %s/voterestart%s starts this wave over and only costs a lost try.",
		TITAN_PLAIN, C_BLUE, C_WHITE, C_BLUE, C_WHITE);
}

public Action Command_Report(int client, int args)
{
	if (Chat_IsHuman(client))
	{
		Report_ReadText(g_sReportText[client], sizeof(g_sReportText[]));
		Report_Menu(client);
	}
	return Plugin_Handled;
}

static void Report_ReadText(char[] text, int maxlen)
{
	GetCmdArgString(text, maxlen);
	StripQuotes(text);
	TrimString(text);
	Chat_StripColorBytes(text);
}

static void Report_Menu(int client)
{
	Menu menu = new Menu(Menu_Report);
	Titan_MenuTitle(menu, g_sReportText[client][0] != '\0' ? "Report\nPick what it is about to send it" : "Report");
	if (CommandExists("sm_call"))
	{
		menu.AddItem(REPORT_PLAYER, "A player (cheating, abuse)");
	}
	for (int i = 0; i < sizeof(g_sReportReasons); i++)
	{
		menu.AddItem(g_sReportReasons[i], g_sReportReasons[i]);
	}
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_Report(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		menu.GetItem(item, g_sReportCategory[client], sizeof(g_sReportCategory[]));
		if (StrEqual(g_sReportCategory[client], REPORT_PLAYER))
		{
			// Players are reported to staff, not as a bug: the call menu asks who and why.
			g_sReportCategory[client][0] = '\0';
			g_sReportText[client][0] = '\0';
			FakeClientCommand(client, "sm_call");
			return 0;
		}
		if (g_sReportText[client][0] != '\0')
		{
			Report_Send(client, g_sReportText[client]);
			return 0;
		}
		Report_Ask(client);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

static void Report_Hint(int client)
{
	Chat_Reply(client, "Type %s!reportmsg%s and what went wrong to send the report, for example %s!reportmsg The bomb is stuck%s. Please give as much detail as possible.",
		C_BLUE, C_WHITE, C_BLUE, C_WHITE);
}

/** The category is picked: the next chat line is what went wrong. */
static void Report_Ask(int client)
{
	// With a plugin handle: a null one marks a private conversation (capture.sp).
	if (!Capture_Start(client, GetMyHandle(), Report_OnLine, 0, float(REPORT_ASK_SECONDS)))
	{
		Report_Hint(client); // another menu waits for their next line
		return;
	}
	s_bReportTyping[client] = true;
	char title[64];
	FormatEx(title, sizeof(title), "Report -> %s", g_sReportCategory[client]);
	Panel panel = TitanMenu_Page(title);
	panel.DrawText("Type what went wrong in chat.\nIt does not show in the chat.\nGive as much detail as possible.");
	panel.DrawText(" ");
	TitanMenu_PageEnd(panel, true, false);
	panel.Send(client, Panel_ReportAsk, MENU_TIME_FOREVER);
	delete panel;
}

/** Back, Exit or another menu: the next line is a chat line again. */
public int Panel_ReportAsk(Menu menu, MenuAction action, int client, int key)
{
	if ((action != MenuAction_Select && action != MenuAction_Cancel) || !s_bReportTyping[client])
	{
		return 0;
	}
	s_bReportTyping[client] = false;
	Capture_Clear(client);
	if (action == MenuAction_Select && key == TITAN_MENU_KEY_BACK)
	{
		Report_Menu(client);
	}
	else if (Chat_IsHuman(client))
	{
		Report_Hint(client);
	}
	return 0;
}

/** The typed line; "" when they typed nothing for a while. */
public void Report_OnLine(int client, const char[] text, any data)
{
	if (!s_bReportTyping[client])
	{
		return;
	}
	s_bReportTyping[client] = false;
	CancelClientMenu(client);
	if (IsChatTrigger())
	{
		return; // a command, maybe !reportmsg: it runs, and is no report
	}
	strcopy(g_sReportText[client], sizeof(g_sReportText[]), text);
	Titan_Utf8Clean(g_sReportText[client]);
	TrimString(g_sReportText[client]);
	if (g_sReportText[client][0] == '\0')
	{
		Report_Hint(client);
		return;
	}
	Report_Send(client, g_sReportText[client]);
}

/** Current MvM wave (1-based), 0 outside MvM. */
static int Report_CurrentWave()
{
	if (!Chat_IsMvM())
	{
		return 0;
	}
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	return resource == -1 ? 0 : GetEntProp(resource, Prop_Send, "m_nMannVsMachineWaveCount");
}

public Action Command_ReportMessage(int client, int args)
{
	if (!Chat_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char message[REPORT_TEXT_LEN];
	Report_ReadText(message, sizeof(message));
	if (g_sReportCategory[client][0] == '\0')
	{
		strcopy(g_sReportText[client], sizeof(g_sReportText[]), message);
		Report_Menu(client);
		return Plugin_Handled;
	}
	if (message[0] == '\0')
	{
		Chat_Reply(client, "Type what went wrong after the command, for example %s!reportmsg The bomb is stuck%s.", C_BLUE, C_WHITE);
		return Plugin_Handled;
	}
	Report_Send(client, message);
	return Plugin_Handled;
}

/** Sends `message` under the category the player picked; both are kept when it cannot be sent now. */
static void Report_Send(int client, const char[] message)
{
	if (!g_bApi)
	{
		Chat_Reply(client, "Service temporarily unavailable. Please try again later.");
		return;
	}
	char map[128];
	GetCurrentMap(map, sizeof(map));
	JSONObject payload = new JSONObject();
	payload.SetString("category", g_sReportCategory[client]);
	payload.SetString("message", message);
	payload.SetString("map", map);
	payload.SetInt("wave", Report_CurrentWave());
	s_bReportAnswered[client] = false;
	bool queued = TitanAPI_EmitWithCallback(client, TITAN_EV_SUPPORT_REPORT, payload, TITAN_EV_SUPPORT_REPORT_FLAGS,
		OnReportResult, GetClientUserId(client));
	delete payload;
	if (queued)
	{
		g_sReportCategory[client][0] = '\0';
		g_sReportText[client][0] = '\0';
		// Not "submitted" yet: OnReportResult knows, and says so.
		if (!s_bReportAnswered[client])
		{
			Chat_Reply(client, "Sending your report...");
		}
	}
	else if (!s_bReportAnswered[client])
	{
		// Refused before it left, with no result to come: no session yet, a full queue.
		Chat_Reply(client, "Your report could not be sent. Please try again later, or open a ticket on titan.tf/tickets/new.");
	}
}

public void OnReportResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return;
	}
	s_bReportAnswered[client] = true;
	if ((status == TitanEvent_Applied || status == TitanEvent_Duplicate) && result != null)
	{
		char url[256];
		result.GetString("url", url, sizeof(url));
		TitanAPI_SanitizeRemoteText(url, sizeof(url));
		Chat_Reply(client, "Your report has been submitted. Thank you for your feedback.");
		Chat_Reply(client, "We will be sending you updates regarding this report to your %s/notifications%s and you can track the progress with this link.",
			C_BLUE, C_WHITE);
		PrintToChat(client, "\x01%s%s", C_BLUE, url);
		return;
	}
	if (status == TitanEvent_Offline || status == TitanEvent_Expired)
	{
		Chat_Reply(client, "Service temporarily unavailable. Your report was not sent, please try again later.");
		return;
	}
	Chat_Reply(client, "Your report could not be sent. Please try again later, or open a ticket on titan.tf/tickets/new.");
}
