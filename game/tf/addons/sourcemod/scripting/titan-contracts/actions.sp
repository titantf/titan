// titan-contracts: accept / cancel / turn in and their results, and the
// completion notice (legacy titan/contract/accept.sp, abandon.sp, turnin.sp,
// complete.sp). Every value decision is server-side: the plugin emits the
// immediate event and reacts to TitanAPI_OnEventResult.

static void Actions_Refresh(int client)
{
	TitanAPI_RefreshPlayer(client, "contracts,wallet");
}

static void Actions_Unavailable(int client, TitanEventStatus status)
{
	if (status == TitanEvent_Offline || status == TitanEvent_Expired || status == TitanEvent_Dropped)
	{
		Titan_PrintToChat(client, "Service temporarily unavailable. Please try again later.");
	}
}

/* ---------------------------------- accept --------------------------------- */

void Actions_Accept(int client, const char[] contractId, const char[] offerId)
{
	if (g_Contract[client].active)
	{
		Titan_PrintToChat(client, "Unable to accept contract as you are currently on another one.");
		return;
	}
	PrintHintText(client, "Accepting Contract..");
	JSONObject payload = new JSONObject();
	payload.SetString("offerId", offerId);
	payload.SetString("contractId", contractId);
	if (!TitanAPI_Emit(client, TITAN_EV_CONTRACTS_ACCEPT, payload, TITAN_EV_CONTRACTS_ACCEPT_FLAGS))
	{
		Titan_PrintToChat(client, "Service temporarily unavailable. Please try again later.");
	}
	delete payload;
}

void Actions_OnAcceptResult(const char[] steamId64, TitanEventStatus status, const char[] code, JSONObject result)
{
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	if (client <= 0)
	{
		return;
	}
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (StrEqual(code, "ALREADY_ACTIVE"))
		{
			Titan_PrintToChat(client, "You already have a contract active.");
		}
		else if (StrEqual(code, "NO_TASKS"))
		{
			Titan_PrintToChat(client, "Failed to fetch tasks for this contract.");
		}
		else if (StrEqual(code, "RANK_LOCKED"))
		{
			// The reason with the player's own numbers is on the site's contracts page.
			Titan_PrintToChat(client, "Your rank is too low for this contract. Its details say what it needs.");
		}
		else if (status == TitanEvent_Rejected)
		{
			Titan_PrintToChat(client, "Failed to fetch this contract.");
		}
		Actions_Unavailable(client, status);
		return;
	}
	char name[96], author[64], stars[32], who[MAX_NAME_LENGTH + 16];
	if (result != null)
	{
		result.GetString("name", name, sizeof(name));
		result.GetString("author", author, sizeof(author));
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		TitanAPI_SanitizeRemoteText(author, sizeof(author));
		Objective_Stars(result.GetInt("level"), stars, sizeof(stars));
	}
	PrintHintText(client, "Contract successfully claimed.");
	Law_Progress(client, 0, LAW_TAKE_JOB);
	Objective_ChatName(client, who, sizeof(who));
	PrintToChatAll("%s has claimed the '%s %s' contract from %s", who, name, stars, author);
	for (int i = 0; i < 3; i++)
	{
		EmitSoundToClient(client, SND_CYOA_ACTIVATE);
	}
	Actions_Refresh(client);
	CreateTimer(3.5, ConTracker_Timer_Open, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

/* ---------------------------------- cancel --------------------------------- */

void Actions_CancelMenu(int client)
{
	if (!g_Contract[client].active)
	{
		return;
	}
	Menu menu = new Menu(Actions_CancelHandler);
	menu.SetTitle("Are you sure you want to cancel this contract?");
	EmitSoundToClient(client, SND_CYOA_OPEN);
	int fee = Contracts_AbandonFee(client);
	char charge[24], line[256];
	Titan_FormatCredits(fee, charge, sizeof(charge));
	if (Contracts_Credits(client) >= fee)
	{
		Format(line, sizeof(line), "Cancel %s (%s)\n  - You will be charged for cancelling this contract.", g_Contract[client].name, charge);
		menu.AddItem(g_Contract[client].runId, line);
	}
	else
	{
		Format(line, sizeof(line), "Cancel %s (%s)\n  - You do not have enough credits to cancel this contract.", g_Contract[client].name, charge);
		menu.AddItem(g_Contract[client].runId, line, ITEMDRAW_DISABLED);
	}
	menu.AddItem("Back", "Go Back");
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Actions_CancelHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char runId[32];
		menu.GetItem(param, runId, sizeof(runId));
		if (param == 0)
		{
			Actions_Abandon(client, runId);
		}
		else
		{
			ConTracker_Active(client);
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

void Actions_Abandon(int client, const char[] runId)
{
	if (!g_Contract[client].active || !StrEqual(runId, g_Contract[client].runId))
	{
		Titan_PrintToChat(client, "Unable to abandon contract as you are not on one.");
		return;
	}
	PrintHintText(client, "Abandoning Job..");
	JSONObject payload = new JSONObject();
	payload.SetString("runId", runId);
	if (!TitanAPI_Emit(client, TITAN_EV_CONTRACTS_ABANDON, payload, TITAN_EV_CONTRACTS_ABANDON_FLAGS))
	{
		Titan_PrintToChat(client, "Service temporarily unavailable. Please try again later.");
	}
	delete payload;
}

void Actions_OnAbandonResult(const char[] steamId64, TitanEventStatus status, const char[] code, JSONObject result)
{
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	if (client <= 0)
	{
		return;
	}
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (StrEqual(code, "INSUFFICIENT_FUNDS"))
		{
			Titan_PrintToChat(client, "You do not have enough credits to cancel this contract.");
		}
		else if (StrEqual(code, "NOT_ACTIVE"))
		{
			Titan_PrintToChat(client, "Unable to abandon contract as you are not on one.");
		}
		Actions_Unavailable(client, status);
		Actions_Refresh(client);
		return;
	}
	char name[96], author[64], stars[32], charge[24], who[MAX_NAME_LENGTH + 16];
	int cents = 0;
	if (result != null)
	{
		result.GetString("name", name, sizeof(name));
		result.GetString("author", author, sizeof(author));
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		TitanAPI_SanitizeRemoteText(author, sizeof(author));
		Objective_Stars(result.GetInt("level"), stars, sizeof(stars));
		cents = result.GetInt("chargedCents");
	}
	Titan_FormatCredits(cents, charge, sizeof(charge));
	PrintHintText(client, "You have cancelled the contract and was charged %s.", charge);
	Objective_ChatName(client, who, sizeof(who));
	PrintToChatAll("%s has cancelled their '%s %s' contract from %s and was charged %s", who, name, stars, author, charge);
	EmitSoundToClient(client, Objective_IsHalloween() ? SND_CANCEL_HALLOWEEN : SND_CANCEL);
	Cache_Clear(client);
	Actions_Refresh(client);
	ConTracker_Open(client);
}

/* --------------------------------- turn in --------------------------------- */

void Actions_TurnIn(int client)
{
	if (!g_Contract[client].active || g_Contract[client].status != CONTRACT_STATUS_COMPLETE)
	{
		return;
	}
	PrintHintText(client, "Transmitting Results..");
	JSONObject payload = new JSONObject();
	payload.SetString("runId", g_Contract[client].runId);
	if (TitanAPI_Emit(client, TITAN_EV_CONTRACTS_TURN_IN, payload, TITAN_EV_CONTRACTS_TURN_IN_FLAGS))
	{
		g_Contract[client].status = CONTRACT_STATUS_TURNING_IN;
		EmitSoundToClient(client, SND_DECODE);
	}
	else
	{
		Titan_PrintToChat(client, "Service temporarily unavailable. Please try again later.");
	}
	delete payload;
}

void Actions_OnTurnInResult(const char[] steamId64, TitanEventStatus status, const char[] code, JSONObject result)
{
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	if (client <= 0)
	{
		return;
	}
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (g_Contract[client].status == CONTRACT_STATUS_TURNING_IN)
		{
			g_Contract[client].status = CONTRACT_STATUS_COMPLETE;
		}
		if (StrEqual(code, "NOT_COMPLETE"))
		{
			Titan_PrintToChat(client, "This contract is not ready to turn in.");
		}
		Actions_Unavailable(client, status);
		Actions_Refresh(client);
		return;
	}
	// Legacy pacing: decode (4.2 s) → accepted sound → rewards 2 s later.
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	JSONArray rewards = result != null && result.HasKey("rewards") ? view_as<JSONArray>(result.Get("rewards")) : null;
	int count = rewards != null ? rewards.Length : 0;
	pack.WriteCell(count);
	char label[128], quality[32];
	for (int i = 0; i < count; i++)
	{
		JSONObject reward = view_as<JSONObject>(rewards.Get(i));
		label[0] = '\0';
		quality[0] = '\0';
		if (reward != null)
		{
			reward.GetString("label", label, sizeof(label));
			reward.GetString("quality", quality, sizeof(quality));
			delete reward;
		}
		pack.WriteString(label);
		pack.WriteString(quality);
	}
	delete rewards;
	CreateTimer(4.2, Actions_Timer_Accepted, pack, TIMER_FLAG_NO_MAPCHANGE | TIMER_DATA_HNDL_CLOSE);
}

public Action Actions_Timer_Accepted(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	if (client <= 0)
	{
		return Plugin_Stop;
	}
	EmitSoundToClient(client, Objective_IsHalloween() ? SND_ACCEPTED_HALLOWEEN : SND_ACCEPTED);
	// Clone for the second stage (this pack is closed with this timer).
	DataPack next = new DataPack();
	next.WriteCell(GetClientUserId(client));
	int count = pack.ReadCell();
	next.WriteCell(count);
	char label[128], quality[32];
	for (int i = 0; i < count; i++)
	{
		pack.ReadString(label, sizeof(label));
		pack.ReadString(quality, sizeof(quality));
		next.WriteString(label);
		next.WriteString(quality);
	}
	CreateTimer(2.0, Actions_Timer_Rewards, next, TIMER_FLAG_NO_MAPCHANGE | TIMER_DATA_HNDL_CLOSE);
	return Plugin_Stop;
}

public Action Actions_Timer_Rewards(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	if (client <= 0)
	{
		return Plugin_Stop;
	}
	int count = pack.ReadCell();
	char label[128], quality[32];
	for (int i = 0; i < count; i++)
	{
		pack.ReadString(label, sizeof(label));
		pack.ReadString(quality, sizeof(quality));
		Objective_PrintRewardAll(client, "earned from a contract", quality, label);
	}
	Cache_Clear(client);
	Actions_Refresh(client);
	ConTracker_Open(client);
	return Plugin_Stop;
}

/* ------------------------------- completion -------------------------------- */

/**
 * notice `contracts.completed` { runId, name, author, level, kind, taskCount, onTime, late }:
 * sounds, law codes for other objectives (finish_job*), announcement.
 */
void Actions_OnCompleted(int client, JSONObject data)
{
	if (!Contracts_IsHuman(client) || data == null)
	{
		return;
	}
	int level = data.GetInt("level");
	if (Objective_IsHalloween())
	{
		EmitSoundToClient(client, SND_COMPLETE_HALLOWEEN);
	}
	else if (level >= 1 && level <= 5)
	{
		EmitSoundToClient(client, level <= 2 ? SND_COMPLETE_NOVICE : (level <= 4 ? SND_COMPLETE_ADVANCED : SND_COMPLETE_EXPERT));
	}
	char name[96], author[64], kind[16], who[MAX_NAME_LENGTH + 16];
	data.GetString("name", name, sizeof(name));
	data.GetString("author", author, sizeof(author));
	data.GetString("kind", kind, sizeof(kind));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));

	Law_Progress(client, 0, LAW_FINISH_JOB);
	int tasks = data.GetInt("taskCount");
	if (StrEqual(kind, "score"))
	{
		Law_Progress(client, 0, LAW_FINISH_JOB_SCORE);
	}
	else if (tasks == 1)
	{
		Law_Progress(client, 0, LAW_FINISH_JOB_SINGLE);
	}
	else if (tasks > 1)
	{
		Law_Progress(client, 0, LAW_FINISH_JOB_MULTI);
	}
	if (StrEqual(author, "Saxton Hale"))
	{
		Law_Progress(client, 0, LAW_FINISH_JOB_SAXTONHALE);
	}
	static const char levels[][] = { "", LAW_FINISH_JOB_LVL1, LAW_FINISH_JOB_LVL2, LAW_FINISH_JOB_LVL3, LAW_FINISH_JOB_LVL4, LAW_FINISH_JOB_LVL5 };
	if (level >= 1 && level <= 5)
	{
		Law_Progress(client, 0, levels[level]);
	}

	Objective_ChatName(client, who, sizeof(who));
	if (data.GetBool("onTime"))
	{
		// Legacy also progressed finish_job_single for on-time completions.
		Law_Progress(client, 0, LAW_FINISH_JOB_SINGLE);
		PrintToChatAll("%s finished their '%s' contract on time", who, name);
	}
	else if (data.GetBool("late"))
	{
		Law_Progress(client, 0, LAW_FINISH_JOB_LATE);
		PrintToChatAll("%s finished their '%s' contract late", who, name);
	}
	g_Contract[client].status = CONTRACT_STATUS_COMPLETE;
	g_Contract[client].completing = false;
	Actions_Refresh(client);
	ConTracker_Open(client);
}
