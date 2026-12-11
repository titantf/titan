// titan-casino: dispatch of server answers (TitanAPI_OnEventResult is the
// persistent path: it survives plugin reloads, unlike per-call callbacks).

public void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                   TitanEventStatus status, const char[] code, JSONObject result)
{
	if (strncmp(type, "casino.", 7) != 0 || status == TitanEvent_Retry)
	{
		return;
	}
	int client = Casino_ClientOf(steamId64);
	if (StrEqual(type, TITAN_EV_CASINO_JACKPOT_DEPOSIT))
	{
		Jackpot_OnDepositResult(client, status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_CASINO_JACKPOT_DRAW))
	{
		Jackpot_OnDrawResult(status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_CASINO_DUEL_CREATE))
	{
		Duels_OnCreateResult(client, status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_CASINO_DUEL_ACCEPT))
	{
		Duels_OnAcceptResult(client, status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_CASINO_DUEL_CANCEL))
	{
		Duels_OnCancelResult(client, status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_CASINO_TOWERS_START))
	{
		Towers_OnStartResult(client, status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_CASINO_TOWERS_STEP))
	{
		Towers_OnStepResult(client, status, code, result);
	}
	else if (StrEqual(type, TITAN_EV_CASINO_TOWERS_CASHOUT))
	{
		Towers_OnCashoutResult(client, status, code, result);
	}
}
