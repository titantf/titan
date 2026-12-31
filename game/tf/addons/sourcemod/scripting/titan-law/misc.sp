// Halloween, pickups, spawns and external plugin forwards (legacy
// titan/law/event.sp "Halloween" / "Others" / "External",
// titan/external/goomba.sp).

void Misc_Init()
{
	HookEvent("halloween_soul_collected", Misc_SoulCollected);
	HookEvent("halloween_skeleton_killed", Misc_SkeletonKilled);
	HookEvent("halloween_pumpkin_grab", Misc_PumpkinGrab);
	HookEvent("player_spawn", Misc_PlayerSpawn);

	HookEntityOutput("item_healthkit_small", "OnPlayerTouch", Misc_HealthKit);
	HookEntityOutput("item_healthkit_medium", "OnPlayerTouch", Misc_HealthKit);
	HookEntityOutput("item_healthkit_full", "OnPlayerTouch", Misc_HealthKit);
	HookEntityOutput("item_ammopack_small", "OnPlayerTouch", Misc_AmmoPack);
	HookEntityOutput("item_ammopack_medium", "OnPlayerTouch", Misc_AmmoPack);
	HookEntityOutput("item_ammopack_full", "OnPlayerTouch", Misc_AmmoPack);
}

public void Misc_SoulCollected(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(GetClientOfUserId(event.GetInt("collecting_player")), 0, LAW_COLLECT_SOUL, event.GetInt("soul_count"));
}

/** The tick of a player's last `kill_skeleton` from another plugin (titan-seasonal's damage hook), 0 once its event came. */
static int s_iSkeletonTold[MAXPLAYERS + 1];

/** Another plugin reported a skeleton for `client`: TF2's own event of that kill follows in this tick. */
void Misc_SkeletonTold(int client)
{
	if (client > 0 && client <= MaxClients)
	{
		s_iSkeletonTold[client] = GetGameTickCount();
	}
}

/** A skeleton counts once: here only when titan-seasonal's damage hook did not see it fall. */
public void Misc_SkeletonKilled(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("player"));
	if (client > 0 && s_iSkeletonTold[client] == GetGameTickCount())
	{
		s_iSkeletonTold[client] = 0;
		return;
	}
	Law_Fire(client, 0, LAW_KILL_SKELETON);
}

void Misc_OnEntityCreated(int entity, const char[] classname)
{
	if (entity > MaxClients && StrEqual(classname, "tf_zombie"))
	{
		SDKHook(entity, SDKHook_OnTakeDamage, Misc_SkeletonHurt);
	}
}

/** Law `damage_skeleton` (titantf/titan#356): what the hit takes of a skeleton's health, not more than it has left. */
public Action Misc_SkeletonHurt(int skeleton, int &attacker, int &inflictor, float &damage, int &damagetype,
	int &weapon, float damageForce[3], float damagePosition[3], int damagecustom)
{
	int amount = RoundFloat(damage);
	int health = GetEntProp(skeleton, Prop_Data, "m_iHealth");
	if (g_bFarmServer || amount <= 0 || health <= 0 || !QL_IsHuman(attacker)
		|| GetEntProp(skeleton, Prop_Send, "m_iTeamNum") == GetClientTeam(attacker))
	{
		return Plugin_Continue;
	}
	static bool said;
	if (!said)
	{
		said = true;
		LogMessage("titan-law: damage on skeletons counts (damage_skeleton)");
	}
	Weapon_BeginTankHit(attacker, (damagetype & DMG_CRIT) != 0);
	Law_Fire(attacker, 0, LAW_DAMAGE_SKELETON, amount < health ? amount : health);
	Weapon_EndEvent();
	return Plugin_Continue;
}

public void Misc_PumpkinGrab(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(GetClientOfUserId(event.GetInt("userid")), 0, LAW_PUMPKIN_GRAB);
}

/** One-life streaks restart (legacy `internal_spawn`, never hooked in legacy). */
public void Misc_PlayerSpawn(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(GetClientOfUserId(event.GetInt("userid")), 0, LAW_INTERNAL_SPAWN);
}

public void Misc_HealthKit(const char[] output, int caller, int activator, float delay)
{
	Law_Fire(activator, 0, LAW_USE_HEALTHKIT);
}

public void Misc_AmmoPack(const char[] output, int caller, int activator, float delay)
{
	Law_Fire(activator, 0, LAW_USE_AMMOPACK);
}

/** Legacy titan/event.sp TF2_OnConditionRemoved: a live player recovering from a daze (stun). */
public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	if (condition == TFCond_Dazed && client > 0 && client <= MaxClients && IsClientInGame(client) && IsPlayerAlive(client))
	{
		Law_Fire(client, 0, LAW_DAZE_END);
	}
}

/** goomba forward (legacy titan/external/goomba.sp): stomps progress `stomp`. */
public Action OnStomp(int attacker, int victim, float &damageMultiplier, float &damageBonus, float &jumpPower)
{
	if (victim > 0 && victim <= MaxClients && IsClientInGame(victim))
	{
		Law_Fire(attacker, victim, LAW_STOMP);
	}
	return Plugin_Continue;
}

/**
 * Zombie Mod forward (zombiemod.smx): `attacker` infected `client`, 0 when nobody did. It is a zombie's kill
 * (#3817), but its player_death has the Dead Ringer flag as nobody died, so Combat_PlayerDeath skips it. The victim
 * is alive and a zombie by now; one who really died had a player_death that counted. As they are on one team now,
 * Law_Fire does not see an enemy nobody plays: that is asked here, and Law_GetTeam names the team they were on (#5206).
 * Who hurt them just before has the assist, also when the zombie is a bot.
 */
public void ZM_OnInfected(int client, int attacker)
{
	if (client <= 0 || client > MaxClients || !IsClientInGame(client) || !IsPlayerAlive(client) || attacker <= 0 || client == attacker
		|| Law_IsUnplayed(LAW_KILL, TitanAutoplay_Is(client), TitanAfk_IsAway(client)))
	{
		return;
	}
	int helper = Combat_HelperOf(client, attacker);
	Round_SetTurned(client);
	bool killed = Law_Fire(attacker, client, LAW_KILL, 1, 0);
	bool helped = helper > 0 && Law_Fire(helper, client, LAW_ASSIST, 1, 0);
	Round_SetTurned(0);
	static bool saidKill, saidAssist;
	if (killed && !saidKill)
	{
		saidKill = true;
		LogMessage("titan-law: an infection in Zombie Mod counts as a kill");
	}
	if (helped && !saidAssist)
	{
		saidAssist = true;
		LogMessage("titan-law: help with an infection in Zombie Mod counts as an assist (#5206)");
	}
}

/** Slender Fortress forwards (legacy Law_OnClientCollectPage / Law_OnClientEscape). */
public void SF2_OnClientCollectPage(int pageEnt, int client)
{
	Law_Fire(client, 0, LAW_SF_FINDITEM);
}

public void SF2_OnClientEscape(int client)
{
	Law_Fire(client, 0, LAW_SF_ESCAPE);
}
