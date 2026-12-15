// titan-chat: in-game bug reports (legacy titan/report.sp, rows 112–114).
// !report → category menu → !reportmsg <text> → immediate `support.report`;
// the server creates the ticket + report and answers with the ticket URL.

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

static char g_sReportCategory[MAXPLAYERS + 1][32];

void Report_Init()
{
	RegConsoleCmd("sm_r", Command_Report, "Report a bug");
	RegConsoleCmd("sm_rep", Command_Report, "Report a bug");
	RegConsoleCmd("sm_report", Command_Report, "Report a bug");
	RegConsoleCmd("sm_reports", Command_Report, "Report a bug");
	RegConsoleCmd("sm_reportmsg", Command_ReportMessage, "Explain the bug you reported");
	HookEvent("mvm_begin_wave", Event_ReportAnnounce, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Event_ReportAnnounce, EventHookMode_PostNoCopy);
	// A lost wave too (titantf/titan#603): that is when /voterestart and /wave help most.
	HookEvent("mvm_wave_failed", Event_ReportAnnounce, EventHookMode_PostNoCopy);
}

void Report_OnDisconnect(int client)
{
	g_sReportCategory[client][0] = '\0';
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
	PrintToChatAll("%s If the map or wave is bugged, report it to us by typing %s/r%s into chat.", CHAT_TAG, C_BLUE, C_WHITE);
	PrintToChatAll("%s Type %s/wave (number)%s to skip to the next wave or %s/voterestart%s to reattempt the current wave.",
		CHAT_TAG, C_BLUE, C_WHITE, C_BLUE, C_WHITE);
}

public Action Command_Report(int client, int args)
{
	if (!Chat_IsHuman(client))
	{
		return Plugin_Handled;
	}
	Menu menu = new Menu(Menu_Report);
	menu.SetTitle("Report\n \n");
	for (int i = 0; i < sizeof(g_sReportReasons); i++)
	{
		menu.AddItem(g_sReportReasons[i], g_sReportReasons[i]);
	}
	menu.Display(client, MENU_TIME_FOREVER);
	return Plugin_Handled;
}

public int Menu_Report(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Select)
	{
		menu.GetItem(item, g_sReportCategory[client], sizeof(g_sReportCategory[]));
		Chat_Reply(client, "Type %s!reportmsg *explanation*%s to explain what went wrong and complete the report. Please provide as much detail as possible.",
			C_BLUE, C_WHITE);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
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
	if (g_sReportCategory[client][0] == '\0')
	{
		Command_Report(client, 0);
		return Plugin_Handled;
	}
	char message[512];
	GetCmdArgString(message, sizeof(message));
	StripQuotes(message);
	TrimString(message);
	Chat_StripColorBytes(message);
	if (message[0] == '\0')
	{
		Chat_Reply(client, "Your report message cannot be empty.");
		return Plugin_Handled;
	}
	if (!g_bApi)
	{
		Chat_Reply(client, "Service temporarily unavailable. Please try again later.");
		return Plugin_Handled;
	}
	char map[128];
	GetCurrentMap(map, sizeof(map));
	JSONObject payload = new JSONObject();
	payload.SetString("category", g_sReportCategory[client]);
	payload.SetString("message", message);
	payload.SetString("map", map);
	payload.SetInt("wave", Report_CurrentWave());
	bool queued = TitanAPI_EmitWithCallback(client, TITAN_EV_SUPPORT_REPORT, payload, TITAN_EV_SUPPORT_REPORT_FLAGS,
		OnReportResult, GetClientUserId(client));
	delete payload;
	if (queued)
	{
		g_sReportCategory[client][0] = '\0';
		Chat_Reply(client, "Your report has been submitted. Thank you for your feedback.");
	}
	return Plugin_Handled;
}

public void OnReportResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0)
	{
		return;
	}
	if ((status == TitanEvent_Applied || status == TitanEvent_Duplicate) && result != null)
	{
		char url[256];
		result.GetString("url", url, sizeof(url));
		TitanAPI_SanitizeRemoteText(url, sizeof(url));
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
	Chat_Reply(client, "Your report could not be submitted (%s).", code);
}
