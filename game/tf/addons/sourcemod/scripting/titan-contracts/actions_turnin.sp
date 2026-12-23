// titan-contracts: turn in, its result and rewards (server-side values; shared helpers: actions.sp).

/* --------------------------------- turn in --------------------------------- */

void Actions_TurnIn(int client)
{
	if (!g_Contract[client].active || g_Contract[client].status != CONTRACT_STATUS_COMPLETE)
	{
		return;
	}
	Titan_ShowLoading(client, "Transmitting Results..", TitanLoading_Slash);
	JSONObject payload = new JSONObject();
	payload.SetString("runId", g_Contract[client].runId);
	if (TitanAPI_Emit(client, TITAN_EV_CONTRACTS_TURN_IN, payload, TITAN_EV_CONTRACTS_TURN_IN_FLAGS))
	{
		g_Contract[client].status = CONTRACT_STATUS_TURNING_IN;
		g_fActionAt[client] = GetEngineTime();
		EmitSoundToClient(client, SND_DECODE, _, SNDCHAN_STATIC);
	}
	else
	{
		Titan_HideLoading(client);
		Titan_PrintToChat(client, "Service temporarily unavailable. Please try again later.");
	}
	delete payload;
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
	Cache_Clear(client);
	Actions_Refresh(client);
	if (!late)
	{
		ConTracker_Open(client);
	}
}
