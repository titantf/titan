// Mann vs. Machine laws (legacy titan/law/event.sp "MvM"): bomb defence,
// tanks, power-up canteens, waves, missions, Machine Attacks episodes,
// shields, sentry busters and currency.
//
// Mission time (titantf/titan#357): complete_mission carries the mission's
// duration in seconds as `extra`, the same for every player on the server.
//   starts    when wave 1 starts, so setup before it doesn't count
//   restarts  each time wave 1 starts again (lost wave 1, mission restarted
//             or changed): nothing of the old attempt is left
//   goes on   through a lost later wave and the breaks between waves
//   unknown   after a map change, after a skipped wave, and when titan-law
//             loaded mid-mission, until wave 1 starts; `extra` is then -1

static float s_flMissionStart;    // GetEngineTime() of wave 1's start, 0.0 = unknown
static int s_iMissionWave = -1;   // last wave started, from 0; -1 = none
static bool s_bWaveWon;           // win_wave was sent for this wave
static int s_iMoneySeen[MAXPLAYERS + 1] = { -1, ... }; // money TF2 had counted at the last look, -1 before the first

void MvM_Init()
{
	HookEvent("mvm_begin_wave", MvM_WaveBegin);
	HookEvent("mvm_bomb_carrier_killed", MvM_BombCarrierKilled);
	HookEvent("mvm_kill_robot_delivering_bomb", MvM_DefendDeliver);
	HookEvent("mvm_bomb_reset_by_player", MvM_ResetBomb);
	HookEvent("mvm_tank_destroyed_by_players", MvM_TankDestroyed);
	HookEvent("npc_hurt", MvM_TankHurt);
	HookEvent("player_used_powerup_bottle", MvM_UsedPowerup);
	HookEvent("mvm_medic_powerup_shared", MvM_SharedPowerup);
	HookEvent("mvm_wave_complete", MvM_WaveComplete);
	HookEvent("mvm_mission_complete", MvM_MissionComplete);
	HookEvent("medigun_shield_blocked_damage", MvM_ShieldDamage);
	HookEvent("mvm_sentrybuster_detonate", MvM_SentryBusterDetonate);
	CreateTimer(1.0, Timer_MvMMoney, _, TIMER_REPEAT);
	LogMessage("titan-law: collected money comes from TF2's own count (#6084)");
}

/** A player joins or leaves: the next look at their money is the first one. */
void MvM_ResetClient(int client)
{
	s_iMoneySeen[client] = -1;
}

void MvM_OnMapStart()
{
	MvM_ClearMissionTime();
	s_bWaveWon = false;
}

static void MvM_ClearMissionTime()
{
	s_flMissionStart = 0.0;
	s_iMissionWave = -1;
}

public void MvM_WaveBegin(Event event, const char[] name, bool dontBroadcast)
{
	s_bWaveWon = false;
	int wave = event.GetInt("wave_index", -1); // from 0
	if (wave == 0)
	{
		s_flMissionStart = GetEngineTime();
	}
	else if (wave < 0 || wave > s_iMissionWave + 1)
	{
		// Waves were skipped (mvm_jumptowave) or not seen: not a full run.
		s_flMissionStart = 0.0;
	}
	s_iMissionWave = wave;
}

/** Whole seconds since wave 1 started, rounded up (at least 1), or -1 when the start is unknown. */
static int MvM_MissionSeconds()
{
	if (s_flMissionStart <= 0.0)
	{
		return -1;
	}
	int seconds = RoundToCeil(GetEngineTime() - s_flMissionStart);
	return seconds > 0 ? seconds : -1;
}

public void MvM_BombCarrierKilled(Event event, const char[] name, bool dontBroadcast)
{
	int level = event.GetInt("level");
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client))
		{
			continue;
		}
		Law_Fire(client, 0, LAW_KILL_BOMB_CARRIER);
		switch (level)
		{
			case 1: Law_Fire(client, 0, LAW_KILL_BOMB_CARRIER_LVL1);
			case 2: Law_Fire(client, 0, LAW_KILL_BOMB_CARRIER_LVL2);
			case 3: Law_Fire(client, 0, LAW_KILL_BOMB_CARRIER_LVL3);
		}
	}
}

public void MvM_DefendDeliver(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(event.GetInt("player"), 0, LAW_KILL_DELIVER_BOMB);
}

public void MvM_ResetBomb(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(event.GetInt("player"), 0, LAW_RESET_BOMB);
}

public void MvM_TankDestroyed(Event event, const char[] name, bool dontBroadcast)
{
	Law_FireAll(LAW_DESTROY_TANK);
}

public void MvM_TankHurt(Event event, const char[] name, bool dontBroadcast)
{
	int attacker = GetClientOfUserId(event.GetInt("attacker_player"));
	int damage = event.GetInt("damageamount");
	int tank = event.GetInt("entindex");
	if (damage <= 0 || !QL_IsHuman(attacker) || tank <= MaxClients || !IsValidEntity(tank))
	{
		return;
	}
	char model[PLATFORM_MAX_PATH];
	GetEntPropString(tank, Prop_Data, "m_ModelName", model, sizeof(model));
	if (StrContains(model, "tank") != -1)
	{
		// Says whether the hit was critical, for a rule with `crit` (#1773).
		Weapon_BeginTankHit(attacker, event.GetBool("crit"));
		Law_Fire(attacker, 0, LAW_DAMAGE_TANK, damage);
		Weapon_EndEvent();
	}
}

public void MvM_UsedPowerup(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(event.GetInt("player"), 0, LAW_USE_POWERUP);
}

public void MvM_SharedPowerup(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(event.GetInt("player"), 0, LAW_SHARE_POWERUP);
}

public void MvM_WaveComplete(Event event, const char[] name, bool dontBroadcast)
{
	MvM_WinWave();
}

/** Once a wave: the last wave of a Machine Attacks episode has no mvm_wave_complete of its own (#1789). */
static void MvM_WinWave()
{
	if (!s_bWaveWon)
	{
		s_bWaveWon = true;
		Law_FireAll(LAW_WIN_WAVE);
	}
}

public void MvM_MissionComplete(Event event, const char[] name, bool dontBroadcast)
{
	MvM_WinWave();
	int seconds = MvM_MissionSeconds();
	LogMessage("titan-law: mission won, complete_mission time %d s%s", seconds, seconds < 0 ? " (start not seen)" : "");
	Law_FireAll(LAW_COMPLETE_MISSION, 0, 0, seconds);
	if (g_bMachineAttacks)
	{
		// titan-mvm sends the event for a won episode (#1789).
		Law_FireAll(LAW_COMPLETE_MA_EPISODE);
	}
	MvM_ClearMissionTime();
}

public void MvM_ShieldDamage(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(GetClientOfUserId(event.GetInt("userid")), 0, LAW_SHIELD_DAMAGE, RoundFloat(event.GetFloat("damage")));
}

/** For the whole team, like a tank: the event names only the owner of the hunted sentry, sent once a Buster. */
public void MvM_SentryBusterDetonate(Event event, const char[] name, bool dontBroadcast)
{
	Law_FireAll(LAW_SENTRYBUSTER_DETONATE);
}

/**
 * Not from mvm_pickup_currency: x10 and x1000 change its amount to a third, and it names whoever walks
 * over the red pack of a Sniper's kill, which is worth nothing (#6084, #4791).
 */
public Action Timer_MvMMoney(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client))
		{
			continue;
		}
		int amount = Titan_MvmCashNew(client, s_iMoneySeen[client]); // 0 outside MvM
		if (amount > 0)
		{
			Law_Fire(client, 0, LAW_COLLECT_MONEY, amount);
		}
	}
	return Plugin_Continue;
}
