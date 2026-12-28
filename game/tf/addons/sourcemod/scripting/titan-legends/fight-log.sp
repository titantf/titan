// titan-legends: what each player did to a legend, and the damage log of each
// legend life (#1155). Per player there are two counts (fight.sp
// Fight_OnTakeDamage): the damage dealt, "Your damage" on the HUD, and the pool
// points scored for it, which pay the loot (robot-loot.sp). They differ on
// x1000, where a point is several health, and for a hit above 150 (#1464).
// When a legend leaves its slot (killed, removed, or its bot leaving) one game
// log line says how many points players scored on it: the total, how many
// players scored, the most one player scored, and the robot's health left. It also counts the hits players landed while the robot could not take
// damage (an uber from a Medic bot, a Bonk, the robots' spawn protection), so
// a "Your damage: 0" can be told apart from damage that is not counted:
//   titan-legends: legend damage legend="..." id=... end=killed robot=60000
//   health=0 credited=60000 hitters=3 top=31000 shielded_hits=0

/** Hits players landed on the legend of each slot while it took no damage. */
static int s_iShieldedHits[MAX_LEGENDS_ACTIVE];

/** `client` hit the robot of `slot`: `points` of the pool, `dealt` health. */
void FightLog_AddYours(int slot, int client, int points, int dealt)
{
	if (client > 0 && client <= MaxClients)
	{
		g_iBossDamage[slot][client] += points;
		g_iBossDealt[slot][client] += dealt;
		g_iHudSlot[client] = slot;
	}
}

/** What players who left did to the legend of each slot, by account: {points, dealt} (#3726). */
static StringMap s_Left[MAX_LEGENDS_ACTIVE];

/** The player leaves: their counts wait for them until this legend is gone. */
void FightLog_KeepYours(int client)
{
	char steamId[32];
	if (IsFakeClient(client) || !GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId)))
	{
		return;
	}
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		int counts[2];
		counts[0] = g_iBossDamage[slot][client];
		counts[1] = g_iBossDealt[slot][client];
		if (g_iBoss[slot] == 0 || (counts[0] <= 0 && counts[1] <= 0))
		{
			continue;
		}
		if (s_Left[slot] == null)
		{
			s_Left[slot] = new StringMap();
		}
		s_Left[slot].SetArray(steamId, counts, sizeof(counts));
	}
}

/** They are back while the legend still fights: the counts go on from there. */
void FightLog_GiveBack(int client)
{
	char steamId[32];
	if (IsFakeClient(client) || !GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId)))
	{
		return;
	}
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		int counts[2];
		if (g_iBoss[slot] == 0 || s_Left[slot] == null || !s_Left[slot].GetArray(steamId, counts, sizeof(counts)))
		{
			continue;
		}
		s_Left[slot].Remove(steamId);
		g_iBossDamage[slot][client] += counts[0];
		g_iBossDealt[slot][client] += counts[1];
		LogMessage("Legends: a player came back to the fight, %d points on slot %d count again", counts[0], slot);
	}
}

/** A player who left takes their counts with them (the client index is reused). */
void FightLog_ClearYours(int client)
{
	if (client > 0 && client <= MaxClients)
	{
		for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
		{
			g_iBossDamage[slot][client] = 0;
			g_iBossDealt[slot][client] = 0;
		}
		g_iHudSlot[client] = -1;
	}
}

/** The legend of `slot` is out on `client`: count from zero. */
void FightLog_Start(int slot, int client)
{
	s_iShieldedHits[slot] = 0;
	delete s_Left[slot]; // of the legend before
	SDKHook(client, SDKHook_OnTakeDamage, FightLog_OnTakeDamage);
}

/** A hit before TF2's own checks: a human's hit on an invulnerable legend is counted as shielded. */
public Action FightLog_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype,
	int &weapon, float damageForce[3], float damagePosition[3], int damagecustom)
{
	int slot = Legends_SlotOf(victim);
	if (slot == -1 || damage <= 0.0 || !Legends_IsHuman(attacker) || attacker == victim)
	{
		return Plugin_Continue;
	}
	if (!g_bBossNeutral[slot] && GetClientTeam(attacker) == GetClientTeam(victim))
	{
		return Plugin_Continue;
	}
	if (FightLog_Invulnerable(victim))
	{
		s_iShieldedHits[slot]++;
	}
	return Plugin_Continue;
}

static bool FightLog_Invulnerable(int client)
{
	return TF2_IsPlayerInCondition(client, TFCond_Ubercharged)
		|| TF2_IsPlayerInCondition(client, TFCond_UberchargedHidden)
		|| TF2_IsPlayerInCondition(client, TFCond_UberchargedCanteen)
		|| TF2_IsPlayerInCondition(client, TFCond_UberchargedOnTakeDamage)
		|| TF2_IsPlayerInCondition(client, TFCond_Bonked)
		|| GetEntProp(client, Prop_Data, "m_takedamage") != 2; // DAMAGE_YES
}

/** The legend of `slot` (on `client`) leaves its slot: its damage line; spawn.sp Spawn_Clear calls it first. */
void FightLog_End(int slot, int client, bool leaving)
{
	bool inGame = IsClientInGame(client);
	// In player_death the robot can still read as alive: health 0 is dead.
	bool alive = inGame && IsPlayerAlive(client) && GetClientHealth(client) > 0;
	int hitters, top;
	int credited = Legends_DamageSummary(g_iBossDamage[slot], MaxClients + 1, hitters, top);
	char title[128], end[16];
	Legends_Title(g_Boss[slot], title, sizeof(title));
	Legends_LifeEnd(leaving, alive, end, sizeof(end));
	LogToGame("titan-legends: legend damage legend=\"%s\" id=%s end=%s robot=%d health=%d credited=%d hitters=%d top=%d shielded_hits=%d",
		title, g_Boss[slot].id, end, g_iBossRobotHealth[slot], alive ? GetClientHealth(client) : 0, credited, hitters, top, s_iShieldedHits[slot]);
	s_iShieldedHits[slot] = 0;
	if (!leaving && inGame)
	{
		SDKUnhook(client, SDKHook_OnTakeDamage, FightLog_OnTakeDamage);
	}
}
