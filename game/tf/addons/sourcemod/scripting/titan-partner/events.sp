// titan-partner: game events into per-player counters.
//
// Only humans on RED or BLU count, and only while the plugin has a key. PvP
// maps: kills and assists on human players of the other team, rounds played
// to the end and rounds won. Mann vs. Machine: robots and giants killed,
// tanks destroyed, waves and missions completed (RED players). titan.tf
// decides what each is worth and caps it.

public void Event_RoundStart(Event event, const char[] name, bool dontBroadcast)
{
	g_bMvM = GameRules_GetProp("m_bPlayingMannVsMachine") != 0;
}

/** Adds one to a counter for a human player who is on a team and not AFK. */
void Count(int client, int counter)
{
	if (g_bKeyOk && !g_bTitanServer && Counted(client) && !IsAfk(client))
	{
		g_iCounts[client][counter]++;
	}
}

/** Adds one to a counter for every counted player on `team` (any team when 0). */
void CountTeam(int team, int counter)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Counted(i) && (team == 0 || GetClientTeam(i) == team))
		{
			Count(i, counter);
		}
	}
}

public void Event_PlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER)
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	int assister = GetClientOfUserId(event.GetInt("assister"));
	if (victim <= 0 || !IsClientInGame(victim) || attacker == victim)
	{
		return;
	}
	if (g_bMvM)
	{
		if (!IsFakeClient(victim) || GetClientTeam(victim) != TEAM_BLU)
		{
			return;
		}
		bool giant = GetEntProp(victim, Prop_Send, "m_bIsMiniBoss") != 0;
		if (Counted(attacker) && GetClientTeam(attacker) == TEAM_RED)
		{
			Count(attacker, giant ? C_GiantKill : C_RobotKill);
		}
		return;
	}
	if (IsFakeClient(victim))
	{
		return;
	}
	int team = GetClientTeam(victim);
	if (attacker > 0 && Counted(attacker) && GetClientTeam(attacker) != team)
	{
		Count(attacker, C_Kill);
	}
	if (assister > 0 && assister != victim && Counted(assister) && GetClientTeam(assister) != team)
	{
		Count(assister, C_Assist);
	}
}

public void Event_RoundWin(Event event, const char[] name, bool dontBroadcast)
{
	if (g_bMvM || event.GetInt("full_round") != 1)
	{
		return;
	}
	int winner = event.GetInt("team");
	CountTeam(0, C_RoundComplete);
	if (winner == TEAM_RED || winner == TEAM_BLU)
	{
		CountTeam(winner, C_RoundWon);
	}
}

public void Event_MvmWave(Event event, const char[] name, bool dontBroadcast)
{
	CountTeam(TEAM_RED, C_WaveCompleted);
}

public void Event_MvmMission(Event event, const char[] name, bool dontBroadcast)
{
	CountTeam(TEAM_RED, C_MissionCompleted);
}

public void Event_MvmTank(Event event, const char[] name, bool dontBroadcast)
{
	CountTeam(TEAM_RED, C_TankDestroyed);
}

public Action Command_Status(int client, int args)
{
	char name[PLATFORM_MAX_PATH];
	int queued = Queue_Scan(name, sizeof(name));
	if (g_bTitanServer)
	{
		ReplyToCommand(client, "[titan-partner] idle: titan-api is loaded (Titan server)");
		return Plugin_Handled;
	}
	if (!g_bKeyOk)
	{
		ReplyToCommand(client, "[titan-partner] no valid titan_partner_key: nothing is reported");
		return Plugin_Handled;
	}
	ReplyToCommand(client, "[titan-partner] partner %s, %s map, %d report(s) queued, last answer %d, next try in %d s",
		g_sPartnerId, g_bMvM ? "MvM" : "PvP", queued, Queue_LastStatus(), Queue_NextTryIn());
	Staff_Status(client);
	return Plugin_Handled;
}

/** Signs the titan.tf test vector (secret "test-secret") and compares. */
public Action Command_SelfTest(int client, int args)
{
	char keyHash[65];
	Sha256Hex("test-secret", 11, keyHash, sizeof(keyHash));
	char payloadHash[65];
	Sha256Hex("{\"v\":1}", 7, payloadHash, sizeof(payloadHash));
	char canonical[192];
	FormatEx(canonical, sizeof(canonical), "titan-partner-v1\n0123456789abcdef01234567\n1766400000\n%s", payloadHash);
	char signature[65];
	HmacSha256Hex(keyHash, canonical, signature, sizeof(signature));
	bool ok = StrEqual(keyHash, "9caf06bb4436cdbfa20af9121a626bc1093c4f54b31c0fa937957856135345b6")
		&& StrEqual(signature, "b70acc6a865181975d39e02cdd783fd1f820fdfca9901cf370ffa8ce26e98e82");
	if (ok)
	{
		ReplyToCommand(client, "[titan-partner] selftest passed: signatures match titan.tf");
	}
	else
	{
		ReplyToCommand(client, "[titan-partner] selftest FAILED: got %s", signature);
	}
	return Plugin_Handled;
}
