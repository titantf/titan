// titan-mvm: what the Chaos effects (#693, chaos.sp) do. Stock TF2 conditions renewed every second
// of wave time, healing, and one damage hook on every player; no tf2attributes. Defenders are the
// humans on RED, robots the bots on BLU (the Civilian and Engineers of a run are left alone).

#define CHAOS_HOLD 1.2                   // a renewed condition outlasts the next second
#define CHAOS_RED_REGEN_SHARE 0.03
#define CHAOS_RED_VAMPIRE_SHARE 0.03
#define CHAOS_RED_SKIN_TAKEN 0.75
#define CHAOS_RED_CRITS_EVERY 20
#define CHAOS_RED_CRITS_LENGTH 5.0
#define CHAOS_RED_UBER_EVERY 30
#define CHAOS_RED_UBER_LENGTH 3.0
#define CHAOS_RED_MARK_LENGTH 5.0
#define CHAOS_RED_GRAVITY_SCALE 0.5
#define CHAOS_BOT_REGEN_SHARE 0.01
#define CHAOS_BOT_VAMPIRE_SHARE 0.01
#define CHAOS_BOT_IRONCLAD_TAKEN 0.8
#define CHAOS_BOT_KRITZ_EVERY 20
#define CHAOS_BOT_KRITZ_LENGTH 4.0
#define CHAOS_BOT_UBER_EVERY 30
#define CHAOS_BOT_UBER_LENGTH 2.0
#define CHAOS_BOT_HEX_LENGTH 3.0

static int g_iChaosHooked[MAXPLAYERS + 1];   // userid the damage hook is on

void ChaosFx_OnDisconnect(int client)
{
	g_iChaosHooked[client] = 0;
}

/** The damage hook on a player, once a userid (SDKHooks drops it when the player leaves). */
void ChaosFx_Hook(int client)
{
	int userid = GetClientUserId(client);
	if (g_iChaosHooked[client] != userid)
	{
		SDKHook(client, SDKHook_OnTakeDamage, ChaosFx_OnTakeDamage);
		g_iChaosHooked[client] = userid;
	}
}

void ChaosFx_HookAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			ChaosFx_Hook(client);
		}
	}
}

static bool ChaosFx_IsDefender(int client)
{
	return IsClientInGame(client) && !IsFakeClient(client) && GetClientTeam(client) == Mvm_HumanTeam();
}

static bool ChaosFx_IsRobot(int client)
{
	return IsClientInGame(client) && IsFakeClient(client) && GetClientTeam(client) == Mvm_RobotTeam();
}

/** Effects that stay on the player end with Chaos (conditions run out on their own), also on who is a spectator by now. */
void ChaosFx_Clear()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client))
		{
			SetEntityGravity(client, 1.0);
		}
	}
}

/** Every second of wave time while Chaos is on. */
void ChaosFx_Tick()
{
	bool redCrits = Chaos_RedHas(CHAOS_RED_CRITS) && Chaos_PulseNow(g_iChaosSeconds - g_iChaosRedSince[CHAOS_RED_CRITS], CHAOS_RED_CRITS_EVERY);
	bool redUber = Chaos_RedHas(CHAOS_RED_UBER) && Chaos_PulseNow(g_iChaosSeconds - g_iChaosRedSince[CHAOS_RED_UBER], CHAOS_RED_UBER_EVERY);
	bool botKritz = Chaos_BotHas(CHAOS_BOT_KRITZ) && Chaos_PulseNow(g_iChaosSeconds - g_iChaosBotSince[CHAOS_BOT_KRITZ], CHAOS_BOT_KRITZ_EVERY);
	bool botUber = Chaos_BotHas(CHAOS_BOT_UBER) && Chaos_PulseNow(g_iChaosSeconds - g_iChaosBotSince[CHAOS_BOT_UBER], CHAOS_BOT_UBER_EVERY);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		if (ChaosFx_IsDefender(client))
		{
			ChaosFx_TickDefender(client, redCrits, redUber);
		}
		else if (ChaosFx_IsRobot(client))
		{
			ChaosFx_TickRobot(client, botKritz, botUber);
		}
	}
}

static void ChaosFx_TickDefender(int client, bool crits, bool uber)
{
	if (Chaos_RedHas(CHAOS_RED_HASTE))
	{
		TF2_AddCondition(client, TFCond_SpeedBuffAlly, CHAOS_HOLD);
	}
	if (Chaos_RedHas(CHAOS_RED_MINICRITS))
	{
		TF2_AddCondition(client, TFCond_Buffed, CHAOS_HOLD);
	}
	if (Chaos_RedHas(CHAOS_RED_REGEN))
	{
		ChaosFx_Heal(client, CHAOS_RED_REGEN_SHARE);
	}
	if (Chaos_RedHas(CHAOS_RED_GRAVITY))
	{
		// Who is lower already stays there: an Anomaly holds them (#3260). 0.0 is normal.
		float gravity = GetEntityGravity(client);
		if (gravity <= 0.0 || gravity > CHAOS_RED_GRAVITY_SCALE)
		{
			SetEntityGravity(client, CHAOS_RED_GRAVITY_SCALE);
		}
	}
	if (crits)
	{
		BuffsKeep_Give(client, TFCond_CritCanteen, CHAOS_RED_CRITS_LENGTH);
	}
	if (uber)
	{
		BuffsKeep_Give(client, TFCond_UberchargedCanteen, CHAOS_RED_UBER_LENGTH);
	}
}

static void ChaosFx_TickRobot(int client, bool kritz, bool uber)
{
	if (Chaos_BotHas(CHAOS_BOT_HASTE))
	{
		TF2_AddCondition(client, TFCond_SpeedBuffAlly, CHAOS_HOLD);
	}
	if (Chaos_BotHas(CHAOS_BOT_REGEN))
	{
		ChaosFx_Heal(client, CHAOS_BOT_REGEN_SHARE);
	}
	if (kritz)
	{
		TF2_AddCondition(client, TFCond_CritCanteen, CHAOS_BOT_KRITZ_LENGTH);
	}
	if (uber)
	{
		TF2_AddCondition(client, TFCond_UberchargedCanteen, CHAOS_BOT_UBER_LENGTH);
	}
}

/** A player's max health with its upgrades and robot attributes (the player resource's value). */
static int ChaosFx_MaxHealth(int client)
{
	int resource = GetPlayerResourceEntity();
	int max = resource == -1 ? 0 : GetEntProp(resource, Prop_Send, "m_iMaxHealth", _, client);
	return max > 0 ? max : GetEntProp(client, Prop_Data, "m_iMaxHealth");
}

static void ChaosFx_Heal(int client, float share)
{
	int health = GetClientHealth(client);
	int healed = Chaos_Heal(health, ChaosFx_MaxHealth(client), share);
	if (healed > health)
	{
		SetEntityHealth(client, healed);
	}
}

/** A new tank (entities.sp): Power Surge counts against it too (#3939). */
void ChaosFx_HookTank(int tank)
{
	SDKHook(tank, SDKHook_OnTakeDamage, ChaosFx_OnTankDamage);
}

public Action ChaosFx_OnTankDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (!g_bChaosOn || g_iChaosSurge == 0 || attacker < 1 || attacker > MaxClients || !ChaosFx_IsDefender(attacker))
	{
		return Plugin_Continue;
	}
	damage *= Chaos_BoostFactor(g_iChaosSurge);
	return Plugin_Changed;
}

public Action ChaosFx_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (!g_bChaosOn || attacker < 1 || attacker > MaxClients || attacker == victim || !IsClientInGame(attacker) || !IsClientInGame(victim))
	{
		return Plugin_Continue;
	}
	float factor = 1.0;
	if (ChaosFx_IsDefender(attacker) && ChaosFx_IsRobot(victim))
	{
		factor = Chaos_BoostFactor(g_iChaosSurge);
		if (Chaos_RedHas(CHAOS_RED_VAMPIRE) && IsPlayerAlive(attacker))
		{
			ChaosFx_Heal(attacker, CHAOS_RED_VAMPIRE_SHARE);
		}
		if (Chaos_RedHas(CHAOS_RED_MARKED))
		{
			TF2_AddCondition(victim, TFCond_MarkedForDeath, CHAOS_RED_MARK_LENGTH);
		}
		if (Chaos_BotHas(CHAOS_BOT_IRONCLAD))
		{
			factor *= CHAOS_BOT_IRONCLAD_TAKEN;
		}
	}
	else if (ChaosFx_IsRobot(attacker) && ChaosFx_IsDefender(victim))
	{
		factor = Chaos_BoostFactor(g_iChaosOverclock);
		if (Chaos_BotHas(CHAOS_BOT_VAMPIRE) && IsPlayerAlive(attacker))
		{
			ChaosFx_Heal(attacker, CHAOS_BOT_VAMPIRE_SHARE);
		}
		if (Chaos_BotHas(CHAOS_BOT_HEXED))
		{
			TF2_AddCondition(victim, TFCond_MarkedForDeath, CHAOS_BOT_HEX_LENGTH);
		}
		if (Chaos_RedHas(CHAOS_RED_SKIN))
		{
			factor *= CHAOS_RED_SKIN_TAKEN;
		}
	}
	if (factor == 1.0)
	{
		return Plugin_Continue;
	}
	damage *= factor;
	return Plugin_Changed;
}
