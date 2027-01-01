// titan-contracts: accept / cancel / turn in and their results, and the
// completion notice (legacy titan/contract/accept.sp, abandon.sp, turnin.sp,
// complete.sp). Every value decision is server-side: the plugin emits the
// immediate event and reacts to TitanAPI_OnEventResult.

void Actions_Refresh(int client)
{
	TitanAPI_RefreshPlayer(client, "contracts,wallet");
}

#define ACTION_LATE_SECONDS 6.0
#define CONTRACT_HELD_TEXT "You already have this contract. Finish and turn it in, or drop it, to take it again."

void Actions_Unavailable(int client, TitanEventStatus status)
{
	if (status == TitanEvent_Expired)
	{
		Titan_PrintToChat(client, "The server did not answer in time. Nothing was changed. You can try again.");
	}
	else if (status == TitanEvent_Offline || status == TitanEvent_Dropped)
	{
		Titan_PrintToChat(client, "Service temporarily unavailable. Please try again later.");
	}
}

/** The press was a while ago: its result opens no menu, the player may be in a fight (#1467). */
bool Actions_IsLate(int client)
{
	return g_fActionAt[client] <= 0.0 || GetEngineTime() - g_fActionAt[client] > ACTION_LATE_SECONDS;
}

/** True, and the player is told, while an action on another contract waits for its result. */
bool Actions_OtherWaits(int client, const char[] runId = "")
{
	if (!Contracts_ActionBusy(client) || StrEqual(g_sActionRun[client], runId))
	{
		return false;
	}
	Titan_PrintToChat(client, "Your last contract action is still going through. Try again in a moment.");
	return true;
}

/** The page of the held contract of `runId`, with its turn in; the Contracts menu when it is not here. */
void Actions_OpenHeld(int client, const char[] runId)
{
	if (Places_Find(client, runId) == -1)
	{
		ConTracker_Open(client);
		return;
	}
	Search_Reset(client);
	ConTracker_Active(client, runId);
}

/* ---------------------------------- accept --------------------------------- */

/** feeAmount, feeCurrency: the entry fee the player just confirmed (#214), 0 for none. */
void Actions_Accept(int client, const char[] contractId, const char[] offerId, int feeAmount, const char[] feeCurrency)
{
	if (Actions_OtherWaits(client))
	{
		return;
	}
	char full[192];
	if (Places_Holds(client, contractId))
	{
		Titan_PrintToChat(client, "%s", CONTRACT_HELD_TEXT);
		return;
	}
	if (Places_Full(client, full, sizeof(full)))
	{
		Titan_PrintToChat(client, "%s", full);
		return;
	}
	// The claim stays a server answer (one offer, first come first served): the
	// loading text is the instant feedback; a second press waits for the first (#41).
	Titan_ShowLoading(client, "Accepting Contract");
	if (Contracts_ActionBusy(client))
	{
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("offerId", offerId);
	payload.SetString("contractId", contractId);
	if (feeAmount > 0)
	{
		// The server charges exactly this, in the accept itself, or nothing.
		JSONObject fee = new JSONObject();
		fee.SetInt("amount", feeAmount);
		fee.SetString("currency", feeCurrency);
		payload.Set("fee", fee);
		delete fee;
	}
	if (TitanAPI_Emit(client, TITAN_EV_CONTRACTS_ACCEPT, payload, TITAN_EV_CONTRACTS_ACCEPT_FLAGS))
	{
		Contracts_ActionStart(client);
	}
	else
	{
		Titan_HideLoading(client);
		Titan_PrintToChat(client, "Service temporarily unavailable. Please try again later.");
	}
	delete payload;
}

/** Why `contracts.accept` refused (codes: packages/game-contract contractsAccept, player-contracts gates). */
static void Actions_AcceptRefused(int client, const char[] code)
{
	char zone[16], reset[48];
	int zoneOffset = Titan_PlayerZone(client, zone, sizeof(zone));
	Titan_FormatZoneReset(GetTime(), zoneOffset, zone, reset, sizeof(reset));
	if (StrEqual(code, "OFFER_GONE"))
	{
		Titan_PrintToChat(client, "Every copy of this contract has been taken. The board restocks at %s.", reset);
	}
	else if (StrEqual(code, "CONTRACT_DISABLED"))
	{
		Titan_PrintToChat(client, "This contract is no longer on the board.");
	}
	else if (StrEqual(code, "LEVEL_REQUIRED"))
	{
		Titan_PrintToChat(client, "Your level is too low for this contract.");
	}
	else if (StrEqual(code, "SIDE_LIMIT"))
	{
		Titan_PrintToChat(client, "You have used all of today's side contracts. The count starts again at %s.", reset);
	}
	else if (StrEqual(code, "GUILD_LIMIT"))
	{
		Titan_PrintToChat(client, "You have taken this guild contract as often as one week allows. The count starts again on Monday at 00:00 UTC.");
	}
	else if (StrEqual(code, "INSUFFICIENT_FUNDS"))
	{
		Titan_PrintToChat(client, "You do not have enough for the entry fee of this contract. Nothing was charged.");
	}
	else if (StrEqual(code, "FEE_CHANGED") || StrEqual(code, "FEE_UNCONFIRMED"))
	{
		// The price in memory is old: ask for the new one, past every cache.
		Titan_PrintToChat(client, "The entry fee of this contract has changed. Nothing was charged. Its page shows the new price.");
		Offers_FetchDetail(g_sDetailContract[client], true);
	}
	else if (StrEqual(code, "FEE_NOT_HERE"))
	{
		Titan_PrintToChat(client, "This contract has an entry fee. Take it on titan.tf or on an official Titan server.");
	}
	else if (StrEqual(code, "OWN_CONTRACT"))
	{
		Titan_PrintToChat(client, "You cannot take your own workshop contract.");
	}
	else if (StrEqual(code, "NOT_ELIGIBLE"))
	{
		Titan_PrintToChat(client, "Workshop contracts need level 5 and a Titan account at least 7 days old.");
	}
	else if (StrEqual(code, "ALREADY_TAKEN"))
	{
		Titan_PrintToChat(client, "You already took this workshop contract. Each player gets one run.");
	}
	else if (StrEqual(code, "AUTHOR_PAYOUT_LIMIT"))
	{
		Titan_PrintToChat(client, "One author can pay you for 3 contracts in 7 days. The ones you hold count too.");
	}
	else
	{
		Titan_PrintToChat(client, "This contract cannot be taken right now. Please try again later.");
	}
}

/** After a refusal: the page with the next step, not an empty screen (#2029). */
static void Actions_RefusedPage(int client, const char[] code)
{
	if (StrEqual(code, "ALREADY_ACTIVE") || StrEqual(code, "ALREADY_HELD"))
	{
		ConTracker_Open(client); // the ones to finish or drop
		return;
	}
	static const char fixable[][] = { "FEE_CHANGED", "FEE_UNCONFIRMED", "FEE_NOT_HERE", "INSUFFICIENT_FUNDS", "LEVEL_REQUIRED", "RANK_LOCKED" };
	for (int i = 0; i < sizeof(fixable); i++)
	{
		if (StrEqual(code, fixable[i]))
		{
			Offers_Detail(client); // it says what this contract needs
			return;
		}
	}
	Offers_List(client); // another one
}

/** The contract just taken, once its claim was shown; never over a menu opened since. */
public Action Actions_ShowTaken(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	char runId[32];
	pack.ReadString(runId, sizeof(runId));
	if (client > 0 && IsClientInGame(client) && GetClientMenu(client) == MenuSource_None)
	{
		Actions_OpenHeld(client, runId);
	}
	return Plugin_Stop;
}

void Actions_OnAcceptResult(const char[] steamId64, TitanEventStatus status, const char[] code, JSONObject result)
{
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	// Claimed or not, the market changed: refresh the offers memory past every cache.
	Offers_Revalidate(true);
	// Retry: still queued, its real result follows; keep the guard so no second claim is sent.
	if (client <= 0 || status == TitanEvent_Retry)
	{
		return;
	}
	bool late = Actions_IsLate(client);
	Contracts_ActionDone(client, "accept");
	Titan_HideLoading(client);
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (StrEqual(code, "ALREADY_ACTIVE"))
		{
			// The plugin did not know yet: taken on the website, or Titan+ just ended.
			char full[192];
			if (!Places_Full(client, full, sizeof(full)))
			{
				strcopy(full, sizeof(full), "All of your contract places are taken. Finish or drop one first.");
			}
			Titan_PrintToChat(client, "%s", full);
			Actions_Refresh(client);
		}
		else if (StrEqual(code, "ALREADY_HELD"))
		{
			Titan_PrintToChat(client, "%s", CONTRACT_HELD_TEXT);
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
			// Every refusal says why (#1174): it used to be "Failed to fetch this contract." for all.
			Actions_AcceptRefused(client, code);
		}
		Actions_Unavailable(client, status);
		if (status == TitanEvent_Rejected && !late)
		{
			Actions_RefusedPage(client, code);
		}
		return;
	}
	char name[96], author[64], stars[32], who[TITAN_CHAT_NAME_BYTES], sound[CONTRACT_SOUND_MAX], runId[32];
	if (result != null)
	{
		if (!result.HasKey("acceptSound") || !result.GetString("acceptSound", sound, sizeof(sound)))
		{
			sound[0] = '\0';
		}
		result.GetString("name", name, sizeof(name));
		result.GetString("author", author, sizeof(author));
		result.GetString("runId", runId, sizeof(runId));
		Cache_MarkKnown(runId);
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
		TitanAPI_SanitizeRemoteText(author, sizeof(author));
		Objective_Stars(result.GetInt("level"), stars, sizeof(stars));
	}
	PrintHintText(client, "Contract successfully claimed.");
	Law_Progress(client, 0, LAW_TAKE_JOB);
	Objective_ChatName(client, who, sizeof(who));
	Titan_PrintNamed(0, "%s has claimed the '%s %s' contract from %s", who, name, stars, author);
	Contracts_PlayAcceptSound(client, sound);
	Actions_Refresh(client);
	if (!late)
	{
		DataPack pack;
		CreateDataTimer(3.5, Actions_ShowTaken, pack, TIMER_FLAG_NO_MAPCHANGE);
		pack.WriteCell(GetClientUserId(client));
		pack.WriteString(runId);
	}
}

/* ---------------------------------- cancel --------------------------------- */

void Actions_CancelMenu(int client, const char[] runId)
{
	int n = Places_Find(client, runId);
	if (n == -1)
	{
		ConTracker_Active(client, runId); // says that it is gone (#3201)
		return;
	}
	Menu menu = new Menu(Actions_CancelHandler);
	EmitSoundToClient(client, SND_CYOA_OPEN);
	// Side contracts cost nothing to drop (contracts.ts on the server).
	int fee = ConTracker_IsSide(client, n) ? 0 : Contracts_AbandonFee(client, n);
	bool enough = Contracts_Credits(client) >= fee;
	char about[256], charge[24];
	Titan_WrapText(g_Contract[client][n].name, about, sizeof(about), TITAN_MENU_WIDTH);
	if (fee > 0)
	{
		Titan_FormatCredits(fee, charge, sizeof(charge));
		Format(about, sizeof(about), "%s\nFee: %s%s", about, charge, enough ? "" : "\nNot enough credits.");
	}
	TitanMenu_SetTitle(menu, "Cancel this contract?", about);
	menu.AddItem(runId, "Yes, cancel it", enough ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	menu.AddItem("Back", "No, keep it");
	menu.ExitBackButton = false;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Actions_CancelHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char runId[32];
		menu.GetItem(0, runId, sizeof(runId));
		if (param == 0)
		{
			Actions_Abandon(client, runId);
		}
		else
		{
			ConTracker_Active(client, runId);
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
	if (Places_Find(client, runId) == -1)
	{
		Titan_PrintToChat(client, "You do not have this contract any more.");
		return;
	}
	if (Actions_OtherWaits(client, runId))
	{
		return;
	}
	// The fee is charged server-side: wait for it, one request at a time (#41).
	Titan_ShowLoading(client, "Cancelling Contract");
	if (Contracts_ActionBusy(client))
	{
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("runId", runId);
	if (TitanAPI_Emit(client, TITAN_EV_CONTRACTS_ABANDON, payload, TITAN_EV_CONTRACTS_ABANDON_FLAGS))
	{
		Contracts_ActionStart(client, runId);
	}
	else
	{
		Titan_HideLoading(client);
		Titan_PrintToChat(client, "Service temporarily unavailable. Please try again later.");
	}
	delete payload;
}

void Actions_OnAbandonResult(const char[] steamId64, TitanEventStatus status, const char[] code, JSONObject result)
{
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	// Retry: still queued, its real result follows; keep the guard so no second fee is risked.
	if (client <= 0 || status == TitanEvent_Retry)
	{
		return;
	}
	bool late = Actions_IsLate(client);
	Contracts_ActionDone(client, "abandon");
	Titan_HideLoading(client);
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		if (StrEqual(code, "INSUFFICIENT_FUNDS"))
		{
			Titan_PrintToChat(client, "You do not have enough credits to cancel this contract.");
		}
		else if (StrEqual(code, "NOT_ACTIVE"))
		{
			Titan_PrintToChat(client, "You do not have this contract any more.");
		}
		Actions_Unavailable(client, status);
		Actions_Refresh(client);
		return;
	}
	char name[96], author[64], stars[32], charge[24], who[TITAN_CHAT_NAME_BYTES];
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
	PrintHintText(client, "You have cancelled the contract and were charged %s.", charge);
	Objective_ChatName(client, who, sizeof(who));
	Titan_PrintNamed(0, "%s has cancelled their '%s %s' contract from %s and was charged %s", who, name, stars, author, charge);
	EmitSoundToClient(client, Objective_IsHalloween() ? SND_CANCEL_HALLOWEEN : SND_CANCEL);
	Places_Close(client, g_sActionRun[client]);
	Panel_Refresh(client);
	Actions_Refresh(client);
	if (!late)
	{
		ConTracker_Open(client);
	}
}

/* ------------------------------- completion -------------------------------- */

/**
 * notice `contracts.completed` { runId, name, author, level, kind, taskCount, onTime, late }:
 * sound (when the goal did not play it), law codes for other objectives (finish_job*), announcement.
 */
void Actions_OnCompleted(int client, JSONObject data)
{
	if (!Contracts_IsHuman(client) || data == null)
	{
		return;
	}
	int level = data.GetInt("level");
	char runId[32];
	data.GetString("runId", runId, sizeof(runId));
	if (!Titan_GoalConfirmed(client, runId))
	{
		Contracts_PlayComplete(client, level); // not heard at the goal (#1516)
	}
	char name[96], author[64], kind[16], who[TITAN_CHAT_NAME_BYTES];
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

	char label[32] = "contract";
	int n = Places_Find(client, runId);
	if (n != -1)
	{
		g_Contract[client][n].status = CONTRACT_STATUS_COMPLETE;
		g_Contract[client][n].completing = false;
		Progress_Label(client, n, label, sizeof(label));
	}
	Objective_ChatName(client, who, sizeof(who));
	if (data.GetBool("onTime"))
	{
		// Legacy also progressed finish_job_single for on-time completions.
		Law_Progress(client, 0, LAW_FINISH_JOB_SINGLE);
		Titan_PrintNamed(0, "%s finished their %s " ... TITAN_CONTRACT_NAME ... " on time", who, label, name);
	}
	else if (data.GetBool("late"))
	{
		Law_Progress(client, 0, LAW_FINISH_JOB_LATE);
		Titan_PrintNamed(0, "%s finished their %s " ... TITAN_CONTRACT_NAME ... " late", who, label, name);
	}
	Actions_Refresh(client);
	Actions_ShowDone(client, runId, name);
}
