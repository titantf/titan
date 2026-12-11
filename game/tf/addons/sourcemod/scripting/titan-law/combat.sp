// Combat laws (legacy titan/law/event.sp "Generic" + Law_OnTakeDamage /
// Law_TraceAttack): deaths, assists, damage, healing and other
// player-vs-player events.

void Combat_Init()
{
	HookEvent("player_death", Combat_PlayerDeath, EventHookMode_Pre);
	HookEvent("player_domination", Combat_PlayerDominated);
	HookEvent("environmental_death", Combat_EnvironmentalDeath);
	HookEvent("damage_resisted", Combat_ResistDamage);
	HookEvent("revive_player_complete", Combat_PlayerRevived);
	HookEvent("player_stunned", Combat_PlayerStunned);
	HookEvent("player_teleported", Combat_PlayerTeleported);
	HookEvent("player_ignited", Combat_PlayerIgnited);
	HookEvent("player_extinguished", Combat_PlayerExtinguished);
	HookEvent("player_shield_blocked", Combat_PlayerShieldBlocked);
	HookEvent("projectile_direct_hit", Combat_ProjectileHit);
	HookEvent("player_healed", Combat_PlayerHealed);
	HookEvent("object_deflected", Combat_ObjectDeflected);
}

void Combat_HookClient(int client)
{
	SDKHook(client, SDKHook_OnTakeDamage, Combat_OnTakeDamage);
	SDKHook(client, SDKHook_TraceAttack, Combat_TraceAttack);
}

static bool Combat_Airborne(int client)
{
	return !(GetEntityFlags(client) & FL_ONGROUND) && GetEntityMoveType(client) != MOVETYPE_NOCLIP;
}

static bool Combat_IsBuiltBy(int inflictor, int builder)
{
	return inflictor > MaxClients && IsValidEntity(inflictor) && HasEntProp(inflictor, Prop_Send, "m_hBuilder")
		&& GetEntPropEnt(inflictor, Prop_Send, "m_hBuilder") == builder;
}

public void Combat_PlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (g_bFarmServer || (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER))
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	if (victim <= 0 || !IsClientInGame(victim))
	{
		return;
	}
	if (!IsFakeClient(victim) && Law_IsIdle(victim))
	{
		return;
	}
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	int assister = GetClientOfUserId(event.GetInt("assister"));
	int custom = event.GetInt("customkill");
	int crit = event.GetInt("crit_type");
	int inflictor = event.GetInt("inflictor_entindex");

	if (QL_IsHuman(victim))
	{
		Law_Fire(victim, 0, LAW_INTERNAL_DEATH);
	}

	if (QL_IsHuman(attacker) && attacker != victim && assister != victim)
	{
		if (QL_IsHuman(victim))
		{
			Combat_BossDeath(victim);
		}
		bool hasAssister = assister > 0 && IsClientInGame(assister);

		Law_Fire(attacker, victim, LAW_KILL, 1, custom);
		if (hasAssister)
		{
			Law_Fire(assister, victim, LAW_ASSIST, 1, custom);
		}
		if (crit == 1)
		{
			Law_Fire(attacker, victim, LAW_KILL_MINICRIT, 1, custom);
			if (hasAssister)
			{
				Law_Fire(assister, victim, LAW_ASSIST_MINICRIT, 1, custom);
			}
		}
		else if (crit == 2)
		{
			Law_Fire(attacker, victim, LAW_KILL_CRIT, 1, custom);
			if (hasAssister)
			{
				Law_Fire(assister, victim, LAW_ASSIST_CRIT, 1, custom);
			}
		}
		if (event.GetBool("silent_kill"))
		{
			Law_Fire(attacker, victim, LAW_KILL_SILENT, 1, custom);
		}
		if (event.GetBool("rocket_jump"))
		{
			Law_Fire(attacker, victim, LAW_KILL_ROCKETJUMP, 1, custom);
		}
		if (Combat_IsBuiltBy(inflictor, attacker))
		{
			Law_Fire(attacker, victim, LAW_KILL_SENTRY);
		}
		if (hasAssister && Combat_IsBuiltBy(inflictor, assister))
		{
			Law_Fire(assister, victim, LAW_ASSIST_SENTRY);
		}
		if (Combat_Airborne(victim))
		{
			Law_Fire(attacker, victim, LAW_KILL_AIRBORNE);
			if (hasAssister)
			{
				Law_Fire(assister, victim, LAW_ASSIST_KILL_AIRBORNE);
			}
		}
		if (Combat_Airborne(attacker))
		{
			Law_Fire(attacker, victim, LAW_KILL_AIRBORNE_WHILE);
			if (hasAssister)
			{
				Law_Fire(assister, victim, LAW_ASSIST_KILL_AIRBORNE_WHILE);
			}
		}
	}

	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && IsPlayerAlive(client))
		{
			Law_Fire(client, victim, LAW_OUTLIVE);
			Law_Fire(client, victim, LAW_KILL_ALL);
		}
	}
}

/** Every human sees a (human) player die: law `boss_death` (target = the victim). */
static void Combat_BossDeath(int victim)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client))
		{
			Law_Fire(client, victim, LAW_BOSS_DEATH);
		}
	}
}

public void Combat_PlayerDominated(Event event, const char[] name, bool dontBroadcast)
{
	int attacker = GetClientOfUserId(event.GetInt("dominator"));
	int victim = GetClientOfUserId(event.GetInt("dominated"));
	if (victim > 0)
	{
		Law_Fire(attacker, victim, LAW_DOMINATE);
	}
}

public void Combat_EnvironmentalDeath(Event event, const char[] name, bool dontBroadcast)
{
	int victim = event.GetInt("victim");
	if (victim > 0 && victim <= MaxClients && IsClientInGame(victim))
	{
		Law_Fire(event.GetInt("killer"), victim, LAW_KILL_ENVIRONMENT);
	}
}

public void Combat_ResistDamage(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(event.GetInt("entindex"), 0, LAW_RESIST_DAMAGE);
}

public void Combat_PlayerRevived(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(event.GetInt("entindex"), 0, LAW_REVIVE_PLAYER);
}

public void Combat_PlayerStunned(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(event.GetInt("stunner"), event.GetInt("victim"), LAW_STUN);
}

public void Combat_PlayerTeleported(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	int builder = GetClientOfUserId(event.GetInt("builderid"));
	if (QL_IsHuman(client) && builder > 0)
	{
		Law_Fire(builder, client, LAW_TELEPORT);
		Law_Fire(builder, client, LAW_TELEPORT_DISTANCE, RoundToCeil(event.GetFloat("dist") / 20.0));
	}
}

public void Combat_PlayerIgnited(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(event.GetInt("pyro_entindex"), event.GetInt("victim_entindex"), LAW_IGNITE);
}

public void Combat_PlayerExtinguished(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(event.GetInt("healer"), event.GetInt("victim"), LAW_EXTINGUISH);
}

/** The blocker (Razorback wearer) progresses, the spy is the target (legacy order). */
public void Combat_PlayerShieldBlocked(Event event, const char[] name, bool dontBroadcast)
{
	int attacker = event.GetInt("attacker_entindex");
	if (QL_IsHuman(attacker))
	{
		Law_Fire(event.GetInt("blocker_entindex"), attacker, LAW_BACKSTAB_BLOCK);
	}
}

public void Combat_ProjectileHit(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(event.GetInt("attacker"), event.GetInt("victim"), LAW_DIRECT_PROJECTILE);
}

public void Combat_PlayerHealed(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(GetClientOfUserId(event.GetInt("healer")), GetClientOfUserId(event.GetInt("patient")), LAW_HEAL, event.GetInt("amount"));
}

public void Combat_ObjectDeflected(Event event, const char[] name, bool dontBroadcast)
{
	Law_Fire(GetClientOfUserId(event.GetInt("userid")), GetClientOfUserId(event.GetInt("ownerid")), LAW_DEFLECT);
}

/** Legacy Law_OnTakeDamage: `damage` for the attacker, `absorb_damage` for the victim (custom damage type as extra). */
public Action Combat_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype, int &weapon, float damageForce[3], float damagePosition[3], int damagecustom)
{
	if (g_bFarmServer || damage <= 0.0 || attacker <= 0 || attacker > MaxClients || victim <= 0 || victim > MaxClients)
	{
		return Plugin_Continue;
	}
	if (!IsClientInGame(attacker) || Law_IsFriendly(victim))
	{
		return Plugin_Continue;
	}
	int amount = RoundFloat(damage);
	if (amount <= 0)
	{
		return Plugin_Continue;
	}
	if (attacker != victim)
	{
		g_iRoundDamage[attacker] += amount;
	}
	Law_Fire(attacker, victim, LAW_DAMAGE, amount, damagetype);
	Law_Fire(victim, attacker, LAW_ABSORB_DAMAGE, amount, damagetype);
	return Plugin_Continue;
}

/** Legacy Law_TraceAttack: hit group 1 (head) → `headshot_damage`. */
public Action Combat_TraceAttack(int victim, int &attacker, int &inflictor, float &damage, int &damagetype, int &ammotype, int hitbox, int hitgroup)
{
	if (hitgroup == 1 && attacker > 0 && attacker <= MaxClients && victim > 0 && victim <= MaxClients)
	{
		Law_Fire(attacker, victim, LAW_HEADSHOT_DAMAGE, RoundFloat(damage));
	}
	return Plugin_Continue;
}
