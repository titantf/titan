// titan-seasonal: what a hit on a dressed horde zombie looks like (#1512).
// The game sprays skeleton goop (spell_skeleton_goop_green) on every hit of a
// tf_zombie, also of the hidden one inside a merc or a robot. For the dressed
// ones that effect is dropped before it is sent, and they get what a player or
// an MvM robot gets instead:
//  - mercs and the Horseless Headless Horsemann: the game's own blood (TFBlood)
//    where the hit landed; like a player, none from a flame thrower;
//  - robots and the Sentry Buster: the game's own robot sparks;
//  - ghosts and Merasmus: nothing.
// Plain skeletons (halloween, zombiemob, the egg, the map's own) keep the goop.
// One message per hit in place of the game's one, and no entities.

#define ZBLOOD_GOOP "spell_skeleton_goop_green"
#define ZBLOOD_SPARKS_LIGHT "bot_impact_light"
#define ZBLOOD_SPARKS_HEAVY "bot_impact_heavy"
#define ZBLOOD_HEAVY_HIT 50.0        // the game's own limit between the two sparks
#define ZBLOOD_NO_ENTITY 2047        // the effect belongs to no entity (kInvalidEHandleParticleEffect)

static int g_iZGoop = INVALID_STRING_INDEX;
static int g_iZSparksLight = INVALID_STRING_INDEX;
static int g_iZSparksHeavy = INVALID_STRING_INDEX;
static int g_iZParticleEffect = INVALID_STRING_INDEX;
static bool g_bZDressedHit; // the tf_zombie hit last is a dressed one
static int g_iZHits;
static int g_iZGoops;

void ZombieBlood_Init()
{
	AddTempEntHook("EffectDispatch", Hook_ZombieGoop);
}

void ZombieBlood_OnMapStart()
{
	g_bZDressedHit = false;
	g_iZGoop = Titan_PrecacheParticle(ZBLOOD_GOOP);
	g_iZSparksLight = Titan_PrecacheParticle(ZBLOOD_SPARKS_LIGHT);
	g_iZSparksHeavy = Titan_PrecacheParticle(ZBLOOD_SPARKS_HEAVY);
	g_iZParticleEffect = Snow_EffectIndex("ParticleEffect");
	if (g_iZGoop == INVALID_STRING_INDEX || g_iZParticleEffect == INVALID_STRING_INDEX)
	{
		LogError("Horde: no index for %s, dressed zombies still show it", ZBLOOD_GOOP);
	}
}

/** Every hit on any tf_zombie comes here first: the goop the game may send next is this zombie's. */
void ZombieBlood_OnHit(bool dressed)
{
	g_bZDressedHit = dressed;
}

/** Only the goop of a dressed zombie is dropped; the damage hook has already sent what replaces it. */
public Action Hook_ZombieGoop(const char[] name, const int[] players, int count, float delay)
{
	if (!g_bZDressedHit || g_iZGoop == INVALID_STRING_INDEX)
	{
		return Plugin_Continue;
	}
	if (TE_ReadNum("m_iEffectName") != g_iZParticleEffect || TE_ReadNum("m_nHitBox") != g_iZGoop)
	{
		return Plugin_Continue;
	}
	g_bZDressedHit = false;
	g_iZGoops++;
	return Plugin_Stop;
}

/** Blood or sparks for one hit by a player, under the game's own rules for players and robots. */
void ZombieBlood_Show(int skeleton, int attacker, float damage, int damagetype, const float force[3], const float position[3])
{
	int kind = ZombieDeath_Kind(skeleton);
	if (kind == ZKind_None || kind == ZKind_Smoke || damage <= 0.0 || damagetype == 0)
	{
		return;
	}
	char held[32];
	int weapon = GetEntPropEnt(attacker, Prop_Send, "m_hActiveWeapon");
	if (weapon > MaxClients && GetEntityClassname(weapon, held, sizeof(held)) && StrEqual(held, "tf_weapon_flamethrower"))
	{
		return;
	}
	float feet[3];
	GetEntPropVector(skeleton, Prop_Data, "m_vecAbsOrigin", feet);
	if (kind == ZKind_Robot || kind == ZKind_Bones)
	{
		ZombieBlood_Sparks(damage < ZBLOOD_HEAVY_HIT ? g_iZSparksLight : g_iZSparksHeavy, feet);
		return;
	}
	float at[3], dir[3];
	at = position;
	if (at[0] == 0.0 && at[1] == 0.0 && at[2] == 0.0)
	{
		at = feet;
		at[2] += 40.0; // no hit point given: the middle of the body, as for a player
	}
	ZombieDeath_Direction(attacker, feet, force, dir);
	TE_Start("TFBlood");
	TE_WriteFloat("m_vecOrigin[0]", at[0]);
	TE_WriteFloat("m_vecOrigin[1]", at[1]);
	TE_WriteFloat("m_vecOrigin[2]", at[2]);
	TE_WriteVector("m_vecNormal", dir);
	TE_WriteNum("entindex", skeleton);
	TE_SendToAllInRange(at, RangeType_Visibility);
	g_iZHits++;
}

/** At the robot's origin, where the game puts them on an MvM robot. */
static void ZombieBlood_Sparks(int effect, const float feet[3])
{
	if (effect == INVALID_STRING_INDEX)
	{
		return;
	}
	float zero[3];
	TE_Start("TFParticleEffect");
	TE_WriteFloat("m_vecOrigin[0]", feet[0]);
	TE_WriteFloat("m_vecOrigin[1]", feet[1]);
	TE_WriteFloat("m_vecOrigin[2]", feet[2]);
	TE_WriteFloat("m_vecStart[0]", feet[0]);
	TE_WriteFloat("m_vecStart[1]", feet[1]);
	TE_WriteFloat("m_vecStart[2]", feet[2]);
	TE_WriteVector("m_vecAngles", zero);
	TE_WriteNum("m_iParticleSystemIndex", effect);
	TE_WriteNum("entindex", ZBLOOD_NO_ENTITY);
	TE_WriteNum("m_iAttachType", 0);
	TE_WriteNum("m_iAttachmentPointIndex", 0);
	TE_WriteNum("m_bResetParticles", 0);
	TE_WriteNum("m_bCustomColors", 0);
	TE_WriteNum("m_bControlPoint1", 0);
	TE_SendToAllInRange(feet, RangeType_Visibility);
	g_iZHits++;
}

/** Since the last call: hits that showed blood or sparks, and goops dropped. For the horde's log line. */
void ZombieBlood_TakeCounts(int &hits, int &goops)
{
	hits = g_iZHits;
	goops = g_iZGoops;
	g_iZHits = 0;
	g_iZGoops = 0;
}
