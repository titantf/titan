// titan-legends: every hit on a legend robot holds to the cap (#1152).
// Fight_OnTakeDamage caps a player's hit at LEGENDS_HIT_CAP in TF2's
// OnTakeDamageAlive, but live MvM x1000 logs of 20 Dec showed legends at full
// health (the rescale line: 98369 / 100000) dead 7 s later, and 110000 health
// legends dead in 3 to 14 s: more than the capped hits can do, so a hit grew
// after that hook. The post hook runs before TF2 checks for a death, so a
// robot left below its health before the hit less what the hook
// let through gets that health back (pure.sp Legends_HitFloor). The first held
// hit of a legend life, and every 100th after it, is logged:
//   titan-legends: legend hit held to the cap id=... health_before=110000
//   health_after=-2990 kept=109850 held=1 damage=150 weapon=752
//   damagetype=0x100000 custom=1
// One second after a legend spawns its max health is checked against its
// robot health, and set right when they differ:
//   titan-legends: legend health check id=... health=110000
//   max_health=110000 robot_health=110000 max_fixed_by=0
// On a robot server the promoted MvM bot also drops what its popfile gave it
// that keeps it from fighting as the legend: weapon restrictions (a
// SecondaryOnly bot holds its lunchbox), SuppressFire and IgnoreEnemies, and a
// sniper, spy or engineer mission.

/** Each slot's legend health before the hit in flight, -1 none. */
static int s_iHitBefore[MAX_LEGENDS_ACTIVE] = { -1, ... };

/** The damage the hook let through on the hit in flight. */
static int s_iHitAllowed[MAX_LEGENDS_ACTIVE];

/** Hits held to the cap in this legend life. */
static int s_iHitsHeld[MAX_LEGENDS_ACTIVE];

/** Fight_OnTakeDamage let `allowed` of a player's hit through on the legend of `slot` at `health`. */
void HitGuard_Before(int slot, int health, int allowed)
{
	s_iHitBefore[slot] = health;
	s_iHitAllowed[slot] = allowed;
}

/**
 * The post hook of a hit on `victim`, the legend of `slot`: holds the hit to
 * what the hook let through. The robot's health after it.
 */
int HitGuard_After(int victim, int slot, float damage, int defindex, int damagetype, int damagecustom)
{
	int health = GetClientHealth(victim);
	int before = s_iHitBefore[slot];
	int kept = Legends_HitFloor(before, s_iHitAllowed[slot]);
	s_iHitBefore[slot] = -1;
	if (kept == -1 || health >= kept)
	{
		return health;
	}
	SetEntityHealth(victim, kept);
	s_iHitsHeld[slot]++;
	if (s_iHitsHeld[slot] % 100 == 1)
	{
		LogToGame("titan-legends: legend hit held to the cap id=%s health_before=%d health_after=%d kept=%d held=%d damage=%.0f weapon=%d damagetype=0x%X custom=%d",
			g_Boss[slot].id, before, health, kept, s_iHitsHeld[slot], damage, defindex, damagetype, damagecustom);
	}
	return kept;
}

/** The legend of `slot` is out on `client` (spawn.sp Spawn_Promote): a clean count, the bot reset, the health check. */
void HitGuard_Promoted(int client, int slot)
{
	s_iHitBefore[slot] = -1;
	s_iHitsHeld[slot] = 0;
	if (g_bRobotServer && IsFakeClient(client))
	{
		// 1032: SuppressFire (8) and IgnoreEnemies (1024); RemoveOnDeath stays.
		SetVariantString("if (self.IsBotOfType(1337)) { self.ClearAllWeaponRestrictions(); self.RemoveBotAttribute(1032); if (self.GetMission() != 0) self.SetMission(0, true); }");
		AcceptEntityInput(client, "RunScriptCode");
	}
	CreateTimer(1.0, HitGuard_Check, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

/** One second in: the legend's max health is its robot health (#1152). */
public Action HitGuard_Check(Handle timer, int userid)
{
	int slot = Legends_SlotOfUserId(userid);
	int client = GetClientOfUserId(userid);
	if (slot == -1 || client == 0 || !IsPlayerAlive(client))
	{
		return Plugin_Stop;
	}
	int robot = g_iBossRobotHealth[slot];
	int max = HitGuard_MaxHealth(client);
	int fixedBy = 0;
	if (g_bAttrib && max > 0 && max != robot)
	{
		Address bonus = TF2Attrib_GetByDefIndex(client, 26);
		float value = bonus != Address_Null ? TF2Attrib_GetValue(bonus) : 0.0;
		fixedBy = robot - max;
		TF2Attrib_SetByDefIndex(client, 26, value + float(fixedBy));
	}
	LogToGame("titan-legends: legend health check id=%s health=%d max_health=%d robot_health=%d max_fixed_by=%d",
		g_Boss[slot].id, GetClientHealth(client), max, robot, fixedBy);
	return Plugin_Stop;
}

/** Max health as the game reports it (attributes included), 0 when unknown. */
int HitGuard_MaxHealth(int client)
{
	int resource = GetPlayerResourceEntity();
	if (resource <= MaxClients || !HasEntProp(resource, Prop_Send, "m_iMaxHealth"))
	{
		return 0;
	}
	return GetEntProp(resource, Prop_Send, "m_iMaxHealth", _, client);
}
