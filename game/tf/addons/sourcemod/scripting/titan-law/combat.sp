// Combat laws (legacy titan/law/event.sp "Generic" + Law_OnTakeDamage /
// Law_TraceAttack): deaths, assists, damage, healing and other
// player-vs-player events.

/** As in TF2: who hurt a player this shortly before their death helped. */
#define COMBAT_ASSIST_SECONDS 3.0

/**
 * The last two enemies (userids) who hurt each player, bots too, and when. TF2 names nobody who helped with an
 * infection of Zombie Mod, as nobody dies (Combat_HelperOf, #5206).
 */
static int s_iHurtBy[MAXPLAYERS + 1][2];
static float s_fHurtAt[MAXPLAYERS + 1][2];

/** A backstab that waits for player_hurt: who did it (userid), when, and the health the victim had (Combat_PlayerHurt). */
enum struct Stab
{
	int attacker;
	int tick;
	int health;
	int type;
}
static Stab s_Stab[MAXPLAYERS + 1];

void Combat_Init()
{
	HookEvent("player_death", Combat_PlayerDeath, EventHookMode_Pre);
	HookEvent("player_hurt", Combat_PlayerHurt, EventHookMode_Pre);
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

void Combat_ForgetHurt(int victim)
{
	s_iHurtBy[victim][0] = 0;
	s_iHurtBy[victim][1] = 0;
}

static void Combat_NoteHurt(int victim, int attacker)
{
	int userid = GetClientUserId(attacker);
	if (s_iHurtBy[victim][0] != userid)
	{
		s_iHurtBy[victim][1] = s_iHurtBy[victim][0];
		s_fHurtAt[victim][1] = s_fHurtAt[victim][0];
		s_iHurtBy[victim][0] = userid;
	}
	s_fHurtAt[victim][0] = GetGameTime();
}

/** The last other enemy who hurt `victim` just before `attacker` got them, 0 when nobody did. */
int Combat_HelperOf(int victim, int attacker)
{
	for (int i = 0; i < 2; i++)
	{
		int helper = GetClientOfUserId(s_iHurtBy[victim][i]);
		if (helper > 0 && helper != attacker && IsClientInGame(helper)
			&& GetGameTime() - s_fHurtAt[victim][i] <= COMBAT_ASSIST_SECONDS)
		{
			return helper;
		}
	}
	return 0;
}

static bool Combat_Airborne(int client)
{
	return !(GetEntityFlags(client) & FL_ONGROUND) && GetEntityMoveType(client) != MOVETYPE_NOCLIP;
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
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	int assister = GetClientOfUserId(event.GetInt("assister"));
	int custom = event.GetInt("customkill");
	int crit = event.GetInt("crit_type");
	int inflictor = event.GetInt("inflictor_entindex");
	bool sentry = attacker > 0 && Weapon_IsSentryOf(inflictor, attacker);
	if (sentry)
	{
		custom = SENTRY_CUSTOM;
	}

	if (QL_IsHuman(victim))
	{
		Law_Fire(victim, 0, LAW_INTERNAL_DEATH);
	}

	// A bot's kill too: Law_Fire sends nothing for the bot, but a player who helped has an assist (#5206).
	if (attacker > 0 && IsClientInGame(attacker) && attacker != victim && assister != victim)
	{
		if (QL_IsHuman(attacker) && QL_IsHuman(victim))
		{
			Combat_BossDeath(victim);
		}
		bool hasAssister = assister > 0 && IsClientInGame(assister);
		Weapon_BeginEvent(victim, attacker);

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
		if (sentry)
		{
			Law_Fire(attacker, victim, LAW_KILL_SENTRY);
		}
		if (hasAssister && Weapon_IsSentryOf(inflictor, assister))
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
		Weapon_EndEvent();
	}

	// Nobody outlives a player who was not in the round (#1747).
	if (Round_Side(victim, true) == LawSide_Out)
	{
		return;
	}
	bool lastLife = Combat_LastLife();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && IsPlayerAlive(client))
		{
			if (lastLife)
			{
				Law_Fire(client, victim, LAW_OUTLIVE);
			}
			Law_Fire(client, victim, LAW_KILL_ALL);
		}
	}
}

/**
 * Does a dead player stay dead for the round here? Outliving somebody who
 * respawns means nothing (titantf/titan#1491). The game mode's file says so
 * (set `lastlife`); a map without a known mode does when it plays Arena rules.
 */
static bool Combat_LastLife()
{
	char mode[32];
	if (GetFeatureStatus(FeatureType_Native, "TitanMode_HasSet") == FeatureStatus_Available
		&& TitanMode_GetId(mode, sizeof(mode)))
	{
		return TitanMode_HasSet("lastlife");
	}
	return Law_MapMode() == LawMapMode_Arena;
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
	// The game sends userids here, unlike player_ignited and player_extinguished.
	Law_Fire(GetClientOfUserId(event.GetInt("stunner")), GetClientOfUserId(event.GetInt("victim")), LAW_STUN);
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

/**
 * These hooks run before TF2 cancels a hit on a teammate, so it is left out here, as for XP
 * (Progression_NeutralFight): a neutral legend's team flips with the fight (#3916).
 */
static bool Combat_IsTeamHit(int victim, int attacker)
{
	if (victim == attacker || !IsClientInGame(victim) || !IsClientInGame(attacker)
		|| GetClientTeam(victim) != GetClientTeam(attacker))
	{
		return false;
	}
	return GetFeatureStatus(FeatureType_Native, "TitanLegends_IsNeutral") != FeatureStatus_Available
		|| (!TitanLegends_IsNeutral(victim) && !TitanLegends_IsNeutral(attacker));
}

/**
 * They run before TF2 cancels a hit on an invulnerable player too (titan-legends, FightLog_Invulnerable). It does no harm,
 * so it is no damage for the attacker. The victim still absorbs it: contracts ask for that under an UberCharge (#5092).
 */
static bool Combat_IsInvulnerable(int client)
{
	return TF2_IsPlayerInCondition(client, TFCond_Ubercharged)
		|| TF2_IsPlayerInCondition(client, TFCond_UberchargedHidden)
		|| TF2_IsPlayerInCondition(client, TFCond_UberchargedCanteen)
		|| TF2_IsPlayerInCondition(client, TFCond_UberchargedOnTakeDamage)
		|| TF2_IsPlayerInCondition(client, TFCond_Bonked)
		|| GetEntProp(client, Prop_Data, "m_takedamage") != 2; // DAMAGE_YES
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
	// DMG_CRIT is set before the game multiplies the damage: `damage` is the base amount.
	int type = Weapon_OnDamage(victim, attacker, inflictor, weapon, damagecustom, (damagetype & DMG_CRIT) != 0);
	int amount = RoundFloat(damage);
	if (amount <= 0 || Combat_IsTeamHit(victim, attacker))
	{
		return Plugin_Continue;
	}
	if (attacker != victim)
	{
		Combat_NoteHurt(victim, attacker);
	}
	if (damagecustom == TF_CUSTOM_BACKSTAB)
	{
		s_Stab[victim].attacker = GetClientUserId(attacker);
		s_Stab[victim].tick = GetGameTickCount();
		s_Stab[victim].health = GetClientHealth(victim);
		s_Stab[victim].type = type;
		return Plugin_Continue;
	}
	Combat_CountDamage(victim, attacker, amount, type, !Combat_IsInvulnerable(victim));
	return Plugin_Continue;
}

/**
 * TF2 asks for twice the victim's health in a backstab, and a boss mode lowers that after our hook: one stab on a boss
 * finished whole contracts (#5372). So a backstab counts the health that it took.
 */
public void Combat_PlayerHurt(Event event, const char[] name, bool dontBroadcast)
{
	int victim = GetClientOfUserId(event.GetInt("userid"));
	if (victim <= 0 || s_Stab[victim].attacker == 0)
	{
		return;
	}
	Stab stab;
	stab = s_Stab[victim];
	s_Stab[victim].attacker = 0;
	int attacker = GetClientOfUserId(stab.attacker);
	if (stab.tick != GetGameTickCount() || attacker <= 0 || event.GetInt("attacker") != stab.attacker)
	{
		return;
	}
	int amount = event.GetInt("damageamount");
	if (amount > stab.health)
	{
		amount = stab.health;
	}
	if (amount > 0)
	{
		Combat_CountDamage(victim, attacker, amount, stab.type, true);
	}
}

/** `harm`: the victim can lose health by it. */
static void Combat_CountDamage(int victim, int attacker, int amount, int type, bool harm)
{
	// The places of top damage are for the players of the round (#1747).
	if (harm && attacker != victim && Round_Side(attacker) == LawSide_Round)
	{
		g_iRoundDamage[attacker] += amount;
	}
	Weapon_BeginEvent(victim, attacker);
	if (harm)
	{
		Law_Fire(attacker, victim, LAW_DAMAGE, amount, type);
	}
	Law_Fire(victim, attacker, LAW_ABSORB_DAMAGE, amount, type);
	Weapon_EndEvent();
}

/** Legacy Law_TraceAttack: hit group 1 (head) → `headshot_damage`. */
public Action Combat_TraceAttack(int victim, int &attacker, int &inflictor, float &damage, int &damagetype, int &ammotype, int hitbox, int hitgroup)
{
	if (hitgroup == 1 && attacker > 0 && attacker <= MaxClients && victim > 0 && victim <= MaxClients
		&& !Combat_IsTeamHit(victim, attacker) && !Combat_IsInvulnerable(victim))
	{
		Law_Fire(attacker, victim, LAW_HEADSHOT_DAMAGE, RoundFloat(damage));
	}
	return Plugin_Continue;
}
