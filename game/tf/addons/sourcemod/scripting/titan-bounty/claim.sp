// titan-bounty: claiming (legacy Client_ClaimBounty from titan/event.sp
// player_death). A human killing a human with an open bounty emits
// `casino.bounty.claim`; Dead Ringer feign deaths (death_flags & 32) and
// suicides never claim. The server pays every open bounty on the victim once
// and the killer takes the victim's head as a trophy (#52): the payload says
// which class and team the victim died as, the server freezes their look.

#define DEATH_FLAG_FEIGN 32

/** The claim that waits for its answer, by victim: one killer can have several (#3728). */
static char s_ClaimEvent[MAXPLAYERS + 1][80];

/** The victim of claim `eventId`, 0 when they left meanwhile. */
static int Claim_VictimOf(const char[] eventId)
{
	for (int victim = 1; victim <= MaxClients; victim++)
	{
		if (g_ClaimPending[victim] && StrEqual(s_ClaimEvent[victim], eventId))
		{
			return victim;
		}
	}
	return 0;
}

/** The claim never reached titan.tf: nobody was paid and the bounty is still open. */
static void Claim_TellUnsent(int killer, int victim)
{
	char money[24], name[TITAN_CHAT_NAME_BYTES];
	Casino_Money(g_OpenCents[victim], money, sizeof(money));
	Casino_Name(victim, name, sizeof(name));
	Casino_Reply(killer, "titan.tf cannot be reached. The $%s bounty on %s%s stays open.", money, name, CASINO_WHITE);
}

/** `players.look` class names, by TFClassType. */
static const char s_ClassNames[][] = { "", "scout", "sniper", "soldier", "demoman", "medic", "heavy", "pyro", "spy", "engineer" };

void Claim_Init()
{
	HookEvent("player_death", Event_PlayerDeath);
}

public void Event_PlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bApi || TitanNoPay_Is())
	{
		return; // a kill on an idle server claims nothing: the bounty stays open (#1728)
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int killer = GetClientOfUserId(event.GetInt("attacker"));
	if (!Casino_IsHuman(victim) || !Casino_IsHuman(killer) || killer == victim)
	{
		return;
	}
	if ((event.GetInt("death_flags") & DEATH_FLAG_FEIGN) || Titan_IsPlayerBoss(killer)) // #1229: a boss claims nothing, the bounty stays open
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
	int cls = view_as<int>(TF2_GetPlayerClass(victim));
	int team = GetClientTeam(victim);
	if (cls > 0 && cls < sizeof(s_ClassNames) && (team == view_as<int>(TFTeam_Red) || team == view_as<int>(TFTeam_Blue)))
	{
		payload.SetString("victimClass", s_ClassNames[cls]);
		payload.SetString("victimTeam", team == view_as<int>(TFTeam_Red) ? "red" : "blu");
	}
	g_ClaimPending[victim] = TitanAPI_EmitEx(killer, TITAN_EV_CASINO_BOUNTY_CLAIM, payload, TITAN_EV_CASINO_BOUNTY_CLAIM_FLAGS,
		s_ClaimEvent[victim], sizeof(s_ClaimEvent[]));
	delete payload;
	if (!g_ClaimPending[victim])
	{
		Claim_TellUnsent(killer, victim);
	}
}

void Claim_OnResult(int killer, const char[] eventId, TitanEventStatus status, JSONObject result)
{
	int pendingVictim = Claim_VictimOf(eventId);
	if (result == null || (status != TitanEvent_Applied && status != TitanEvent_Duplicate))
	{
		// NO_BOUNTY (already claimed), victim left: nothing to show.
		if (pendingVictim > 0)
		{
			g_ClaimPending[pendingVictim] = false;
			if (status == TitanEvent_Rejected)
			{
				g_OpenCents[pendingVictim] = 0;
				TitanAPI_RefreshPlayer(pendingVictim, "bounty");
			}
			else if (status == TitanEvent_Expired && killer > 0)
			{
				Claim_TellUnsent(killer, pendingVictim);
			}
		}
		return;
	}
	char victimSteamId[32], money[24];
	result.GetString("victimSteamId", victimSteamId, sizeof(victimSteamId));
	int victim = Casino_ClientOf(victimSteamId);
	int claimed = result.GetInt("claimedCents");
	bool head = result.HasKey("head") && result.GetBool("head");
	int heads = result.HasKey("heads") ? result.GetInt("heads") : 0;
	Casino_Money(claimed, money, sizeof(money));
	if (victim > 0)
	{
		g_ClaimPending[victim] = false;
		g_OpenCents[victim] = 0;
	}
	if (killer > 0 && victim > 0)
	{
		char kName[TITAN_CHAT_NAME_BYTES], vName[TITAN_CHAT_NAME_BYTES];
		Casino_Name(killer, kName, sizeof(kName));
		Casino_Name(victim, vName, sizeof(vName));
		if (head)
		{
			Casino_ChatAll("%s%s has CLAIMED the $%s bounty on %s%s and taken their head.", kName, CASINO_THISTLE, money, vName, CASINO_THISTLE);
			Casino_Chat(killer, "Trophy: %s%s's head. Heads taken: %d.", vName, CASINO_WHITE, heads);
		}
		else
		{
			Casino_ChatAll("%s%s has CLAIMED the $%s bounty on %s%s.", kName, CASINO_THISTLE, money, vName, CASINO_THISTLE);
		}
		LogMessage("bounty head: %L claimed $%s on %L (head %d, heads %d)", killer, money, victim, head, heads);
	}
	else if (killer > 0)
	{
		char kName[TITAN_CHAT_NAME_BYTES];
		Casino_Name(killer, kName, sizeof(kName));
		Casino_ChatAll("%s%s has CLAIMED a $%s bounty.", kName, CASINO_THISTLE, money);
	}
	if (status == TitanEvent_Applied)
	{
		Bounty_Law(killer, LAW_CLAIM_BOUNTY);
	}
}
