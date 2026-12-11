// titan-bounty: claiming (legacy Client_ClaimBounty from titan/event.sp
// player_death). A human killing a human with an open bounty emits
// `casino.bounty.claim`; Dead Ringer feign deaths (death_flags & 32) and
// suicides never claim. The server pays every open bounty on the victim once.

#define DEATH_FLAG_FEIGN 32

static int s_ClaimVictim[MAXPLAYERS + 1];   // killer → userid of the victim being claimed

void Claim_Init()
{
	HookEvent("player_death", Event_PlayerDeath);
}

public void Event_PlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bApi)
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int killer = GetClientOfUserId(event.GetInt("attacker"));
	if (!Casino_IsHuman(victim) || !Casino_IsHuman(killer) || killer == victim)
	{
		return;
	}
	if (event.GetInt("death_flags") & DEATH_FLAG_FEIGN)
	{
		return;
	}
	if (g_OpenCents[victim] <= 0 || g_ClaimPending[victim])
	{
		return;
	}
	char victimSteamId[32];
	if (!TitanAPI_GetSteamId64(victim, victimSteamId, sizeof(victimSteamId)))
	{
		return;
	}
	JSONObject payload = new JSONObject();
	payload.SetString("victimSteamId", victimSteamId);
	g_ClaimPending[victim] = TitanAPI_Emit(killer, TITAN_EV_CASINO_BOUNTY_CLAIM, payload, TITAN_EV_CASINO_BOUNTY_CLAIM_FLAGS);
	delete payload;
	if (g_ClaimPending[victim])
	{
		s_ClaimVictim[killer] = GetClientUserId(victim);
	}
}

void Claim_OnResult(int killer, TitanEventStatus status, JSONObject result)
{
	int pendingVictim = killer > 0 ? GetClientOfUserId(s_ClaimVictim[killer]) : 0;
	if (killer > 0)
	{
		s_ClaimVictim[killer] = 0;
	}
	if (result == null || (status != TitanEvent_Applied && status != TitanEvent_Duplicate))
	{
		// NO_BOUNTY (already claimed), victim left, offline: nothing to show.
		if (pendingVictim > 0)
		{
			g_ClaimPending[pendingVictim] = false;
			if (status == TitanEvent_Rejected)
			{
				g_OpenCents[pendingVictim] = 0;
				TitanAPI_RefreshPlayer(pendingVictim, "bounty");
			}
		}
		return;
	}
	char victimSteamId[32], money[24];
	result.GetString("victimSteamId", victimSteamId, sizeof(victimSteamId));
	int victim = Casino_ClientOf(victimSteamId);
	int claimed = result.GetInt("claimedCents");
	Casino_Money(claimed, money, sizeof(money));
	if (victim > 0)
	{
		g_ClaimPending[victim] = false;
		g_OpenCents[victim] = 0;
	}
	if (killer > 0 && victim > 0)
	{
		Casino_ChatAll("%s%N has CLAIMED the $%s bounty on %N.", CASINO_THISTLE, killer, money, victim);
	}
	else if (killer > 0)
	{
		Casino_ChatAll("%s%N has CLAIMED a $%s bounty.", CASINO_THISTLE, killer, money);
	}
	if (status == TitanEvent_Applied)
	{
		Bounty_Law(killer, LAW_CLAIM_BOUNTY);
	}
}
