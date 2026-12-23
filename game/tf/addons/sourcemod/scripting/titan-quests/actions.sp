// Pin / replace / report (legacy titan/quest/{pin,replace,report}.sp). Each is
// a typed event; the server validates ownership, the 6 h replace cooldown and
// picks the new quest. Outcomes a player waits for are shown from
// TitanAPI_OnEventResult (errors) and the `quests.replaced` notice (success).

void Actions_Init()
{
	RegConsoleCmd("sm_rq", Command_ReportQuest, "Report the contract chosen in the !mycontracts menu: !rq <message>");
	RegConsoleCmd("sm_cqr", Command_ReportQuestCancel, "Cancel a contract report.");
}

/** Track or untrack one quest (#748; optimistic, the snapshot confirms). */
void Actions_Pin(int client, int slot)
{
	float started = GetEngineTime();
	int index = Quest_Index(client, slot);
	if (!g_Quest[index].used)
	{
		return;
	}
	bool pinned = !g_Quest[index].pinned;
	if (pinned && TitanTracking_Count(client) >= TITAN_TRACK_MAX)
	{
		// The side panel is full: say so now, a star that is not shown would lie (#1269).
		TitanTracking_Refused(client, "TRACK_LIMIT");
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("playerQuestId", g_Quest[index].id);
	payload.SetBool("pinned", pinned);
	bool queued = TitanAPI_Emit(client, TITAN_EV_QUESTS_PIN, payload, TITAN_EV_QUESTS_PIN_FLAGS);
	delete payload;
	if (!queued)
	{
		Titan_PrintToChat(client, "Contracts are unavailable right now. Please try again later.");
		return;
	}
	g_Quest[index].pinned = pinned;
	// Also in the local snapshot: a `quests` update before the (debounced) event
	// is applied re-reads `pinned` and would flip the star back (#41). A refusal
	// refreshes the section (Actions_OnResult).
	TitanTracking_PatchLocal(client, "quest", g_Quest[index].id, pinned);
	char path[32];
	Format(path, sizeof(path), "quests.items.%d", slot);
	JSONObject patch = new JSONObject();
	patch.SetBool("pinned", pinned);
	TitanAPI_PatchLocal(client, path, patch);
	delete patch;
	// Draw the side panel now, not at the next tick.
	Panel_Refresh(client);
	TitanTracking_Hint(client, pinned, Panel_FitsMap(client, slot));
	TitanPerf_Log("quest-pin", "cache", started);
}

/** Replace one quest with a quest of the same / a different gamemode. */
void Actions_Replace(int client, int slot, bool sameGamemode)
{
	int index = Quest_Index(client, slot);
	if (!g_Quest[index].used)
	{
		return;
	}
	if (!Actions_CanReplace(client))
	{
		Actions_PrintCooldown(client);
		return;
	}
	// One replace at a time: the cooldown in memory only moves when the server
	// answers, so a quick second confirm would spend a second request (#41).
	if (g_fReplaceAt[client] > 0.0 && GetEngineTime() - g_fReplaceAt[client] < QUESTS_REPLACE_TIMEOUT)
	{
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("playerQuestId", g_Quest[index].id);
	payload.SetString("mode", sameGamemode ? "same" : "different");
	bool queued = TitanAPI_Emit(client, TITAN_EV_QUESTS_REPLACE, payload, TITAN_EV_QUESTS_REPLACE_FLAGS);
	delete payload;
	if (!queued)
	{
		Titan_PrintToChat(client, "Contracts are unavailable right now. Please try again later.");
		return;
	}
	g_fReplaceAt[client] = GetEngineTime();
}

bool Actions_CanReplace(int client)
{
	return g_iReplaceAvailableAt[client] <= Quest_Now();
}

void Actions_PrintCooldown(int client)
{
	char left[32];
	QL_Remaining(g_iReplaceAvailableAt[client] - Quest_Now(), left, sizeof(left));
	Titan_PrintToChat(client, "You can replace one daily contract every 6 hours, or sooner with an Alter consumable. Next replace in %s.", left);
}

/** Start a report: the next !rq message describes the issue. */
void Actions_BeginReport(int client, int slot)
{
	int index = Quest_Index(client, slot);
	if (!g_Quest[index].used)
	{
		return;
	}
	strcopy(g_sReportQuest[client], QUEST_ID_LEN, g_Quest[index].questId);
	Titan_PrintToChat(client, "Please describe the issue with this contract using the command in the format \"!rq <message>\" (without brackets).");
	Titan_PrintToChat(client, "To cancel this operation, type \"!cqr\"");
}

public Action Command_ReportQuest(int client, int args)
{
	if (!QL_IsHuman(client))
	{
		return Plugin_Handled;
	}
	// The report is a queued event: nothing waits on the backend (#41).
	float started = GetEngineTime();
	if (g_sReportQuest[client][0] == '\0')
	{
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
		Titan_PrintToChat(client, "Your message cannot be empty.");
		return Plugin_Handled;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("questId", g_sReportQuest[client]);
	payload.SetString("message", message);
	bool queued = TitanAPI_Emit(client, TITAN_EV_QUESTS_REPORT, payload, TITAN_EV_QUESTS_REPORT_FLAGS);
	delete payload;
	if (!queued)
	{
		Titan_PrintToChat(client, "Contracts are unavailable right now. Please try again later.");
		return Plugin_Handled;
	}
	g_sReportQuest[client][0] = '\0';
	Titan_PrintToChat(client, "Your report has been submitted.");
	TitanPerf_Log("quest-report", "cache", started);
	return Plugin_Handled;
}

public Action Command_ReportQuestCancel(int client, int args)
{
	if (client > 0)
	{
		float started = GetEngineTime();
		g_sReportQuest[client][0] = '\0';
		Titan_PrintToChat(client, "Contract reporting has been cancelled.");
		TitanPerf_Log("quest-report-cancel", "cache", started);
	}
	return Plugin_Handled;
}

/** Failures of pin / replace (success arrives as a notice / snapshot update). */
void Actions_OnResult(const char[] type, const char[] steamId64, TitanEventStatus status, const char[] code)
{
	if (StrEqual(type, TITAN_EV_QUESTS_REPLACE) && status != TitanEvent_Retry)
	{
		// The replace's server time (nobody waits: the notice / snapshot shows it).
		int owner = TitanAPI_FindClientBySteamId64(steamId64);
		if (owner > 0 && g_fReplaceAt[owner] > 0.0)
		{
			TitanPerf_Log("quest-replace", "bg", g_fReplaceAt[owner]);
			g_fReplaceAt[owner] = 0.0;
		}
	}
	if (status == TitanEvent_Applied || status == TitanEvent_Duplicate || status == TitanEvent_Retry)
	{
		return;
	}
	bool replace = StrEqual(type, TITAN_EV_QUESTS_REPLACE);
	if (!replace && !StrEqual(type, TITAN_EV_QUESTS_PIN))
	{
		return;
	}
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	if (client <= 0)
	{
		return;
	}
	if (!replace)
	{
		// Track / Untrack refused (#748): the list is full, or the contract ended.
		// The next snapshot restores the real state.
		TitanAPI_RefreshPlayer(client, "quests,tracking");
		TitanTracking_Refused(client, code);
		return;
	}
	if (StrEqual(code, "COOLDOWN"))
	{
		Actions_PrintCooldown(client);
	}
	else if (StrEqual(code, "NO_QUEST_AVAILABLE"))
	{
		Titan_PrintToChat(client, "No contract is available for this replacement. Your contract was kept.");
	}
	else if (StrEqual(code, "NOT_FOUND"))
	{
		Titan_PrintToChat(client, "This contract is not active any more.");
		TitanAPI_RefreshPlayer(client, "quests");
	}
	else
	{
		Titan_PrintToChat(client, "Your contract could not be replaced right now. Please try again later.");
	}
}
