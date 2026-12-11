// Mann vs. Machine laws (legacy titan/law/event.sp "MvM"): bomb defence,
// tanks, power-up canteens, waves, missions, Machine Attacks episodes,
// shields, sentry busters and currency.

void MvM_Init()
{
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
	HookEvent("mvm_pickup_currency", MvM_Currency);
	AddCommandListener(MvM_ChangeLevel, "changelevel");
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
		Law_Fire(attacker, 0, LAW_DAMAGE_TANK, damage);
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
	Law_FireAll(LAW_WIN_WAVE);
}

public void MvM_MissionComplete(Event event, const char[] name, bool dontBroadcast)
{
	Law_FireAll(LAW_COMPLETE_MISSION);
}

/** A Machine Attacks episode counts when the map changes after 25 minutes of play. */
public Action MvM_ChangeLevel(int client, const char[] command, int args)
{
	// Only the server console / engine (client 0), never a client-sent command.
	if (client == 0 && g_bMachineAttacks && !g_bEpisodeCompleted && GetEngineTime() - g_flRoundStart >= 1500.0)
	{
		g_bEpisodeCompleted = true;
		Law_FireAll(LAW_COMPLETE_MA_EPISODE);
	}
	return Plugin_Continue;
}

public void MvM_ShieldDamage(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(GetClientOfUserId(event.GetInt("userid")), 0, LAW_SHIELD_DAMAGE, RoundFloat(event.GetFloat("damage")));
}

public void MvM_SentryBusterDetonate(Event event, const char[] name, bool dontBroadcast)
{
	int client = event.GetInt("player");
	if (QL_IsHuman(client) && IsPlayerAlive(client))
	{
		Law_Fire(client, 0, LAW_SENTRYBUSTER_DETONATE);
	}
}

public void MvM_Currency(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(event.GetInt("player"), 0, LAW_COLLECT_MONEY, event.GetInt("currency"));
}
