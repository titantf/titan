// titan-contracts: turn in, its result and rewards (server-side values; shared helpers: actions.sp).
// "Turn in all ready" (#2029) sends one after the other: each waits for the answer to the one before.

#define DONE_KEY_OPEN 7
#define DONE_SECONDS 30

/** The contract the completion panel opens. */
static char s_sDoneRun[MAXPLAYERS + 1][32];

/** Opens by itself, often in a fight: 7 and 0, because 1 to 6 are weapon keys. */
void Actions_ShowDone(int client, const char[] runId, const char[] name)
{
	strcopy(s_sDoneRun[client], sizeof(s_sDoneRun[]), runId);
	char title[192];
	Titan_WrapText(name, title, sizeof(title), TITAN_MENU_WIDTH);
	Format(title, sizeof(title), "Contract complete\n%s", title);
	Panel panel = new Panel();
	Titan_PanelTitle(panel, title);
	panel.DrawText(" ");
	panel.CurrentKey = DONE_KEY_OPEN;
	panel.DrawItem("Open it to turn it in");
	TitanMenu_PageEnd(panel, false, false);
	panel.Send(client, Actions_DoneHandler, DONE_SECONDS);
	delete panel;
}

public int Actions_DoneHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action == MenuAction_Select && key == DONE_KEY_OPEN && Contracts_IsHuman(client))
	{
		Actions_OpenHeld(client, s_sDoneRun[client]);
	}
	return 0;
}

/** The player turns in every finished contract: the next one goes when this one is answered. */
static bool s_bTurnInAll[MAXPLAYERS + 1];

void Actions_ResetTurnInAll(int client)
{
	s_bTurnInAll[client] = false;
}

/** Finished, and no bonus is still open: turning it in gives up nothing. */
static bool Actions_IsReady(int client, int n)
{
	return g_Contract[client][n].active && g_Contract[client][n].status == CONTRACT_STATUS_COMPLETE
		&& Contracts_BonusOpen(client, n) == 0;
}

static int Actions_ReadyCount(int client)
{
	int count = 0;
	for (int n = 0; n < g_iHeld[client]; n++)
	{
		count += Actions_IsReady(client, n) ? 1 : 0;
	}
	return count;
}

/** The first row of the Contracts menu when two or more are ready. */
void Actions_AddTurnInAll(int client, Menu menu)
{
	int ready = Actions_ReadyCount(client);
	if (ready > 1)
	{
		char line[48];
		FormatEx(line, sizeof(line), "Turn in all ready (%d)", ready);
		menu.AddItem("turnin", line);
	}
}

void Actions_TurnInAll(int client)
{
	if (Actions_OtherWaits(client))
	{
		return;
	}
	s_bTurnInAll[client] = true;
	if (!Actions_TurnInNext(client))
	{
		ConTracker_Open(client);
	}
}

/** Sends the next finished contract; false when there is none, or it could not be sent. */
static bool Actions_TurnInNext(int client)
{
	for (int n = 0; n < g_iHeld[client]; n++)
	{
		if (Actions_IsReady(client, n))
		{
			char runId[32];
			strcopy(runId, sizeof(runId), g_Contract[client][n].runId);
			Actions_TurnIn(client, runId);
			break;
		}
	}
	s_bTurnInAll[client] = s_bTurnInAll[client] && Contracts_ActionBusy(client);
	return s_bTurnInAll[client];
}

/* --------------------------------- turn in --------------------------------- */

void Actions_TurnIn(int client, const char[] runId)
{
	int n = Places_Find(client, runId);
	if (n == -1 || g_Contract[client][n].status != CONTRACT_STATUS_COMPLETE)
	{
		ConTracker_Active(client, runId); // its state now, or that it is gone (#3201)
		return;
	}
	// One request at a time: its result names no contract, the plugin remembers which one it is about.
	if (Actions_OtherWaits(client, runId))
	{
		return;
	}
	Titan_ShowLoading(client, "Transmitting Results..", TitanLoading_Slash);
	if (Progress_Pending(client, n))
	{
		TitanAPI_FlushCounters(client, true); // the last points of a bonus go first (#1795)
	}
	JSONObject payload = new JSONObject();
	payload.SetString("runId", runId);
	if (TitanAPI_Emit(client, TITAN_EV_CONTRACTS_TURN_IN, payload, TITAN_EV_CONTRACTS_TURN_IN_FLAGS))
	{
		g_Contract[client][n].status = CONTRACT_STATUS_TURNING_IN;
		Contracts_ActionStart(client, runId, true);
		EmitSoundToClient(client, SND_DECODE, _, SNDCHAN_STATIC);
	}
	else
	{
		Titan_HideLoading(client);
		Titan_PrintToChat(client, "Service temporarily unavailable. Please try again later.");
	}
	delete payload;
}

/** Why the server refused it: also a contract that was turned in on titan.tf first. */
static void Actions_TurnInRefused(int client, const char[] code)
{
	if (StrEqual(code, "NOT_COMPLETE"))
	{
		Titan_PrintToChat(client, "This contract was already turned in, or it is not finished yet.");
	}
	else if (StrEqual(code, "ALREADY_PAID"))
	{
		Titan_PrintToChat(client, "You were already paid for this contract.");
	}
	else if (StrEqual(code, "TRADE_BANNED"))
	{
		Titan_PrintToChat(client, "You have a trade ban. You can turn in this workshop contract when it ends.");
	}
	else if (code[0] != '\0')
	{
		Titan_PrintToChat(client, "This contract cannot be turned in right now (%s).", code);
	}
}

/** It is closed but paid nothing: say why ("Finished after the time limit: not paid."). */
static void Actions_TellUnpaid(int client, JSONObject result)
{
	JSONArray skipped = result != null && result.HasKey("skipped") ? view_as<JSONArray>(result.Get("skipped")) : null;
	char reason[128];
	for (int i = 0; skipped != null && i < skipped.Length; i++)
	{
		skipped.GetString(i, reason, sizeof(reason));
		TitanAPI_SanitizeRemoteText(reason, sizeof(reason));
		if (StrContains(reason, "not paid") != -1)
		{
			Titan_PrintToChat(client, "%s", reason);
		}
		else
		{
			Titan_PrintToChat(client, "Not paid: %s", reason); // the name of a reward
		}
	}
	delete skipped;
}

void Actions_OnTurnInResult(const char[] steamId64, TitanEventStatus status, const char[] code, JSONObject result)
{
	int client = TitanAPI_FindClientBySteamId64(steamId64);
	if (client <= 0 || status == TitanEvent_Retry)
	{
		return;
	}
	bool late = Actions_IsLate(client);
	Contracts_ActionDone(client, "turnin");
	Titan_HideLoading(client);
	if (IsClientInGame(client))
	{
		StopSound(client, SNDCHAN_STATIC, SND_DECODE);
	}
	if (status != TitanEvent_Applied && status != TitanEvent_Duplicate)
	{
		int n = Places_Find(client, g_sActionRun[client]);
		if (n != -1 && g_Contract[client][n].status == CONTRACT_STATUS_TURNING_IN)
		{
			g_Contract[client][n].status = CONTRACT_STATUS_COMPLETE;
		}
		if (status == TitanEvent_Rejected)
		{
			Actions_TurnInRefused(client, code);
		}
		s_bTurnInAll[client] = false;
		Actions_Unavailable(client, status);
		Actions_Refresh(client);
		return;
	}
	if (!IsClientInGame(client))
	{
		return; // on the way to the next map: titan-api tells them there
	}
	// The rewards show with the answer: the old 4.2 s + 2 s of pacing made players
	// wait for something they already had (#1516).
	EmitSoundToClient(client, Objective_IsHalloween() ? SND_ACCEPTED_HALLOWEEN : SND_ACCEPTED);
	JSONArray rewards = result != null && result.HasKey("rewards") ? view_as<JSONArray>(result.Get("rewards")) : null;
	char label[128], quality[32];
	for (int i = 0; rewards != null && i < rewards.Length; i++)
	{
		JSONObject reward = view_as<JSONObject>(rewards.Get(i));
		if (reward == null)
		{
			continue;
		}
		reward.GetString("label", label, sizeof(label));
		reward.GetString("quality", quality, sizeof(quality));
		delete reward;
		Objective_PrintRewardAll(client, "earned from a contract", quality, label);
	}
	delete rewards;
	Actions_TellUnpaid(client, result);
	Places_Close(client, g_sActionRun[client]);
	Panel_Refresh(client);
	if (s_bTurnInAll[client] && !late && Actions_TurnInNext(client))
	{
		return; // the last one reads the new state and opens the menu
	}
	if (s_bTurnInAll[client] && Actions_ReadyCount(client) > 0)
	{
		Titan_PrintToChat(client, "The server is slow. More contracts are ready to turn in: !contracts");
	}
	s_bTurnInAll[client] = false;
	Actions_Refresh(client);
	if (!late)
	{
		ConTracker_Open(client);
	}
}

/**
 * notice `contracts.eggReady` { runId, name, egg }: a hatch contract is done and
 * its run is gone (#5430). No law codes: it is no finished job.
 */
void Actions_OnEggReady(int client, JSONObject data)
{
	if (!Contracts_IsHuman(client) || data == null)
	{
		return;
	}
	char runId[32], egg[96];
	data.GetString("runId", runId, sizeof(runId));
	data.GetString("egg", egg, sizeof(egg));
	TitanAPI_SanitizeRemoteText(egg, sizeof(egg));
	if (!Titan_GoalConfirmed(client, runId))
	{
		Contracts_PlayComplete(client, 0); // not heard at the goal (#1516)
	}
	Titan_PrintPlain(client, "Your " ... TITAN_CONTRACT_NAME ... " is ready to hatch. Open it on titan.tf/pets/incubator.", egg[0] != '\0' ? egg : "pet egg");
	Places_Close(client, runId);
	Panel_Refresh(client);
	Actions_Refresh(client);
}
