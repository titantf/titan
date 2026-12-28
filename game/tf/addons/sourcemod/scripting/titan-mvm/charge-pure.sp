// titan-mvm: the pure part of charged robots (#883, ported from Renown's charge.inc, chaos.inc
// and surges.inc, AGPL-3.0; tier names #1461), no game state: which tier a roll gives, the chance
// per wave, the health, damage and size factors, the Cursed traits, the Volatile blast, the kill
// XP, the body fire of each tier and which robots get one of the few.
// Included before charge.sp by titan-mvm.sp and by tests/test-titan-mvm-charge.sp on its own.
// Needs <sourcemod>.
//
//   Overclocked  size 1.3x, health 2x, damage 1.3x, fires 10% faster (blue)
//   Australium   size 1.65x, health 4.5x, damage 1.75x, fires 30% faster,
//                moves 15% faster (gold)
//   Cursed       Australium, plus two different Cursed traits (purple)
//
// The factors work on top of what the popfile, titan's defender scaling and the x1000 factor
// already gave the robot, so they hold at x1000.

#define CHARGE_NONE 0
#define CHARGE_OVER 1
#define CHARGE_MEGA 2
#define CHARGE_CHAOS 3
#define CHARGE_TIERS 4

// Caps on a charged robot's size, and on a giant's health and damage factor.
// 1.9 is TF2's own biggest giant: maps are made for it. At 2.2 a giant stuck on Estate, too wide
// to come within reach of its next path point (#1543).
#define CHARGE_MAX_SCALE 1.9
#define CHARGE_MAX_GIANT_SCALE 1.9
#define CHARGE_MAX_GIANT_HEALTH 3.0
#define CHARGE_MAX_GIANT_DAMAGE 1.5
// Of the charged robots, in percent: Overclocked, Australium; the rest Cursed.
#define CHARGE_OVER_SHARE 85
#define CHARGE_MEGA_SHARE 12
// An Overcharge Storm: 3x as many, at most 600 in 1000, tiers 70 / 22 / 8, kill XP half again.
#define CHARGE_STORM_TIMES 3
#define CHARGE_STORM_CAP 600
#define CHARGE_STORM_OVER_SHARE 70
#define CHARGE_STORM_MEGA_SHARE 22
#define CHARGE_STORM_XP_PERCENT 150
// A kill's XP per tier, as a multiple of titan_mvm_charge_xp (the Overclocked kill).
#define CHARGE_MEGA_XP_TIMES 3
#define CHARGE_CHAOS_XP_TIMES 6

// Cursed traits (Renown chaos.inc): a Cursed robot rolls two different ones.
#define TRAIT_VAMPIRIC 0     // heals half the damage it deals to defenders
#define TRAIT_REGENERATING 1 // heals 2% of its max health every second
#define TRAIT_IRONCLAD 2     // takes 35% less damage, no knockback
#define TRAIT_VOLATILE 3     // blows up a second after it dies
#define TRAIT_HASTE 4        // TF2's speed boost
#define TRAIT_UBER_PULSE 5   // every 15 s, 3 s of Uber
#define TRAIT_KRITZ 6        // every 10 s, 4 s of crits
#define TRAIT_HEXED 7        // defenders it hits are Marked for Death for 5 s
#define TRAIT_TRAITS 8

#define TRAIT_VAMPIRIC_PERCENT 50
// One Vampiric hit heals at most this percent of the robot's charged max health: x1000 hits are
// huge, so without it one hit would fill the bar.
#define TRAIT_VAMPIRIC_HIT_CAP 5
#define TRAIT_REGEN_PERCENT 2
#define TRAIT_IRONCLAD_TAKEN 0.65

stock const float g_fChargeScale[CHARGE_TIERS] = { 1.0, 1.3, 1.65, 1.65 };
stock const float g_fChargeHealth[CHARGE_TIERS] = { 1.0, 2.0, 4.5, 4.5 };
stock const float g_fChargeDamage[CHARGE_TIERS] = { 1.0, 1.3, 1.75, 1.75 };
stock const float g_fChargeFireRate[CHARGE_TIERS] = { 1.0, 1.1, 1.3, 1.3 };
stock const float g_fChargeMoveSpeed[CHARGE_TIERS] = { 1.0, 1.0, 1.15, 1.15 };
stock const int g_iChargeColor[CHARGE_TIERS][3] = { { 255, 255, 255 }, { 94, 152, 217 }, { 255, 215, 0 }, { 134, 80, 172 } };
// The name above the head: the tier's colour, for Cursed a lighter purple that reads on its black outline.
stock const int g_iChargeNameColor[CHARGE_TIERS][3] = { { 255, 255, 255 }, { 94, 152, 217 }, { 255, 215, 0 }, { 158, 108, 196 } };
stock const char g_sChargeNames[CHARGE_TIERS][] = { "", "Overclocked", "Australium", "Cursed" };
// "destroyed an Australium Heavy", "destroyed a Cursed Heavy".
stock const char g_sChargeArticles[CHARGE_TIERS][] = { "a", "an", "an", "a" };
stock const char g_sChargeChat[CHARGE_TIERS][] = { "\x07FFFFFF", "\x075E98D9", "\x07FFD700", "\x078650AC" };
// The fire over a charged robot's whole body (#1461): stock TF2 particle systems, a few per tier.
// Each one starts its flames at random places on the hitboxes of the player it is attached to, so
// it needs that player (charge-look.sp), not an info_particle_system. TF2 has no ready-made body
// fire in these colours, so each tier combines the nearest ones:
//   Overclocked  blue flames above, blue-green flames below
//   Australium   orange-gold flames above, gold flames below, gold wisps all over
//   Cursed       TF2's purple ghost fire all over, purple flames, glow and sparks above
#define CHARGE_FIRES 9
stock const char g_sChargeFires[CHARGE_FIRES][] =
{
	"utaunt_multicurse_blue_flamebot",
	"utaunt_multicurse_blue_flametop",
	"utaunt_multicurse_red_flamebot",
	"utaunt_multicurse_red_flametop",
	"utaunt_burningdesire_orange_flames",
	"ghost_pumpkin",
	"utaunt_multicurse_purple_flamebot",
	"utaunt_multicurse_purple_glowbot",
	"utaunt_multicurse_purple_sparklebot"
};
stock const int g_iChargeFireTier[CHARGE_FIRES] = { CHARGE_OVER, CHARGE_OVER, CHARGE_MEGA, CHARGE_MEGA, CHARGE_MEGA, CHARGE_CHAOS, CHARGE_CHAOS, CHARGE_CHAOS, CHARGE_CHAOS };
// About how many particles each keeps alive in a player's game (rate x lifetime in its .pcf file).
stock const int g_iChargeFireParticles[CHARGE_FIRES] = { 120, 120, 120, 120, 100, 199, 120, 120, 36 };
stock const char g_sTraitNames[TRAIT_TRAITS][] = { "Vampiric", "Regenerating", "Ironclad", "Volatile", "Haste", "Uber Pulse", "Kritz Bursts", "Hexed" };
// Indexed by TFClassType.
stock const char g_sChargeClassNames[10][] = { "robot", "Scout", "Sniper", "Soldier", "Demoman", "Medic", "Heavy", "Pyro", "Spy", "Engineer" };

/** "Australium Soldier", "Cursed Giant Heavy": the name above a charged robot's head. */
stock void Charge_NameText(int tier, const char[] label, char[] out, int maxlen)
{
	FormatEx(out, maxlen, "%s %s", g_sChargeNames[tier], label);
}

/**
 * Charged robots per thousand on `wave` (1 = the first): `startPct` on wave 1, `stepPct` more
 * each wave after, at most `capPct`.
 */
stock int Charge_PerMille(int wave, float startPct, float stepPct, float capPct)
{
	float pct = startPct + (wave > 1 ? float(wave - 1) * stepPct : 0.0);
	if (pct > capPct)
	{
		pct = capPct;
	}
	int perMille = RoundToNearest(pct * 10.0);
	return perMille < 0 ? 0 : (perMille > 1000 ? 1000 : perMille);
}

/** The chance per thousand for fewer defenders: `cut` is titan's defender cut (0.25 to 1). */
stock int Charge_ForDefenders(int perMille, float cut)
{
	if (cut >= 1.0)
	{
		return perMille;
	}
	return RoundToNearest(float(perMille) * (cut > 0.0 ? cut : 0.0));
}

/** Charged robots per thousand in an Overcharge Storm. */
stock int Charge_StormPerMille(int perMille)
{
	int stormed = perMille * CHARGE_STORM_TIMES;
	return stormed > CHARGE_STORM_CAP ? CHARGE_STORM_CAP : stormed;
}

/** The tier of a charged robot; `roll` is 1 to 100. Without Cursed robots their share is Australium. */
stock int Charge_ForRoll(int roll, bool storm, bool chaos)
{
	int over = storm ? CHARGE_STORM_OVER_SHARE : CHARGE_OVER_SHARE;
	int mega = storm ? CHARGE_STORM_MEGA_SHARE : CHARGE_MEGA_SHARE;
	if (roll <= over)
	{
		return CHARGE_OVER;
	}
	if (roll <= over + mega || !chaos)
	{
		return CHARGE_MEGA;
	}
	return CHARGE_CHAOS;
}

stock bool Charge_ValidTier(int tier)
{
	return tier > CHARGE_NONE && tier < CHARGE_TIERS;
}

stock float Charge_HealthFactor(int tier, bool giant)
{
	if (!Charge_ValidTier(tier))
	{
		return 1.0;
	}
	float factor = g_fChargeHealth[tier];
	return giant && factor > CHARGE_MAX_GIANT_HEALTH ? CHARGE_MAX_GIANT_HEALTH : factor;
}

stock float Charge_DamageFactor(int tier, bool giant)
{
	if (!Charge_ValidTier(tier))
	{
		return 1.0;
	}
	float factor = g_fChargeDamage[tier];
	return giant && factor > CHARGE_MAX_GIANT_DAMAGE ? CHARGE_MAX_GIANT_DAMAGE : factor;
}

/** The health the factor goes on: up to 1.5 times the max is an overheal (#3377), more is a health set without a max. */
stock int Charge_BaseHealth(int health, int most, bool guest)
{
	return health > most && (guest || float(health) > float(most) * 1.5) ? health : most;
}

/** `now` is still the value the charge gave, `given` (0.0: none). */
stock bool Charge_IsStill(float now, float given)
{
	return given > 0.0 && FloatAbs(now - given) < 0.002;
}

/** The charged max health of a robot with `base` max health, at least 1. */
stock int Charge_MaxHealth(int base, int tier, bool giant)
{
	int health = RoundToCeil(float(base > 1 ? base : 1) * Charge_HealthFactor(tier, giant));
	return health > 0 ? health : 1;
}

/**
 * Size on top of what the mission gave (a giant is already 1.75x), capped so a charged giant
 * still fits through the map's doors. A robot the mission made bigger than the cap keeps its size.
 */
stock float Charge_Scale(float current, int tier, bool giant)
{
	if (current <= 0.0)
	{
		current = 1.0;
	}
	if (!Charge_ValidTier(tier))
	{
		return current;
	}
	float scale = current * g_fChargeScale[tier];
	float maxScale = giant ? CHARGE_MAX_GIANT_SCALE : CHARGE_MAX_SCALE;
	if (maxScale < current)
	{
		maxScale = current;
	}
	return scale > maxScale ? maxScale : scale;
}

/** The "fire rate bonus" attribute value for `tier` on top of `current` (lower fires faster). */
stock float Charge_FireRateValue(float current, int tier)
{
	if (current <= 0.0)
	{
		current = 1.0;
	}
	return Charge_ValidTier(tier) ? current / g_fChargeFireRate[tier] : current;
}

/** Sentry Busters, boss bar robots and titan-legends' legends are never charged. */
stock bool Charge_IsExemptRobot(bool buster, bool bossBar, const char[] name)
{
	return buster || bossBar || Charge_IsLegendName(name);
}

/** A legend of titan-legends: it names its robot "Legend <numeral> · <name>" (Legends_Title). */
stock bool Charge_IsLegendName(const char[] name)
{
	return strncmp(name, "Legend ", 7) == 0 && StrContains(name, " · ") != -1;
}

/** Two different traits as bits: `first` in 0..TRAIT_TRAITS-1, `second` in 0..TRAIT_TRAITS-2. */
stock int Charge_TraitPair(int first, int second)
{
	if (second >= first)
	{
		second++;
	}
	return (1 << first) | (1 << second);
}

stock bool Charge_HasTrait(int traits, int trait)
{
	return trait >= 0 && trait < TRAIT_TRAITS && (traits & (1 << trait)) != 0;
}

/** "Vampiric and Ironclad". */
stock void Charge_TraitLine(int traits, char[] out, int maxlen)
{
	out[0] = '\0';
	int named = 0;
	for (int trait = 0; trait < TRAIT_TRAITS; trait++)
	{
		if (!Charge_HasTrait(traits, trait))
		{
			continue;
		}
		if (named > 0)
		{
			StrCat(out, maxlen, " and ");
		}
		StrCat(out, maxlen, g_sTraitNames[trait]);
		named++;
	}
}

/** What a Vampiric hit of `damage` heals: half of it, at most 5% of the robot's `maxHealth`. */
stock int Charge_VampiricHeal(float damage, int maxHealth)
{
	if (damage <= 0.0 || maxHealth <= 0)
	{
		return 0;
	}
	float heal = damage * float(TRAIT_VAMPIRIC_PERCENT) / 100.0;
	float cap = float(maxHealth) * float(TRAIT_VAMPIRIC_HIT_CAP) / 100.0;
	return RoundToFloor(heal > cap ? cap : heal);
}

/** Regenerating: 2% of `maxHealth` a second, at least 1. */
stock int Charge_RegenHeal(int maxHealth)
{
	int heal = RoundToCeil(float(maxHealth) * float(TRAIT_REGEN_PERCENT) / 100.0);
	return heal > 0 ? heal : 1;
}

/** Health after healing `amount`, never past `maxHealth`, never below what it had. */
stock int Charge_Healed(int health, int amount, int maxHealth)
{
	if (amount <= 0 || health >= maxHealth)
	{
		return health;
	}
	return health + amount > maxHealth ? maxHealth : health + amount;
}

/**
 * A Volatile robot's blast: `sharePct` percent of its charged max health at the centre (#883: so
 * it matters at x1000, where Renown's flat 150 did not), falling to half at the edge of
 * `radius`, nothing past it.
 */
stock float Charge_BlastDamage(int maxHealth, float sharePct, float distance, float radius)
{
	if (distance < 0.0)
	{
		distance = 0.0;
	}
	if (distance > radius || radius <= 0.0 || maxHealth <= 0)
	{
		return 0.0;
	}
	float centre = float(maxHealth) * sharePct / 100.0;
	return centre * (1.0 - 0.5 * distance / radius);
}

/** The blast on one defender takes at most `capPct` percent of its `victimMax` (0: no cap). */
stock float Charge_CapBlast(float damage, int victimMax, float capPct)
{
	if (capPct <= 0.0 || victimMax <= 0)
	{
		return damage;
	}
	float cap = float(victimMax) * capPct / 100.0;
	return damage > cap ? cap : damage;
}

/** Base XP for destroying a robot of `tier` (`baseXp` for Overclocked); an assist gets half. */
stock int Charge_KillXp(int baseXp, int tier, bool storm)
{
	if (!Charge_ValidTier(tier) || baseXp <= 0)
	{
		return 0;
	}
	int xp = baseXp;
	if (tier == CHARGE_MEGA)
	{
		xp *= CHARGE_MEGA_XP_TIMES;
	}
	else if (tier == CHARGE_CHAOS)
	{
		xp *= CHARGE_CHAOS_XP_TIMES;
	}
	return storm ? xp * CHARGE_STORM_XP_PERCENT / 100 : xp;
}

/** Whether an Australium arrival line may show: one a `interval` seconds for the whole server. */
stock bool Charge_NoticeDue(float now, float nextAt, float interval)
{
	// Further ahead than one interval is left over from an earlier map (game time restarts).
	return now >= nextAt || nextAt - now > interval;
}

/** How many particle systems make the body fire of `tier`; 0 for no tier. */
stock int Charge_FireSystems(int tier)
{
	int systems = 0;
	for (int fire = 0; fire < CHARGE_FIRES; fire++)
	{
		if (g_iChargeFireTier[fire] == tier)
		{
			systems++;
		}
	}
	return systems;
}

/** About how many particles the body fire of `tier` keeps alive; 0 for no tier. */
stock int Charge_FireParticles(int tier)
{
	int particles = 0;
	for (int fire = 0; fire < CHARGE_FIRES; fire++)
	{
		if (g_iChargeFireTier[fire] == tier)
		{
			particles += g_iChargeFireParticles[fire];
		}
	}
	return particles;
}

/**
 * Who gets one of the `max` body fires: the strongest tiers first, and within a tier the robots
 * that already have one, so a fire does not hop between them. `tiers` is 0 for nobody.
 */
stock void Charge_PickEffects(const int[] tiers, const bool[] has, bool[] give, int count, int max)
{
	int given = 0;
	for (int index = 0; index < count; index++)
	{
		give[index] = false;
	}
	for (int tier = CHARGE_TIERS - 1; tier > CHARGE_NONE; tier--)
	{
		for (int pass = 0; pass < 2; pass++)
		{
			for (int index = 0; index < count && given < max; index++)
			{
				if (tiers[index] == tier && has[index] == (pass == 0))
				{
					give[index] = true;
					given++;
				}
			}
		}
	}
}

/** Base XP to pay now: `want`, but never past `cap` (`paid` so far); cap 0 is no cap. */
stock int Charge_CapXp(int want, int paid, int cap)
{
	if (want <= 0)
	{
		return 0;
	}
	if (cap <= 0)
	{
		return want;
	}
	int left = cap - paid;
	if (left <= 0)
	{
		return 0;
	}
	return want < left ? want : left;
}

/** Charge_CapXp by Steam account, so leaving and coming back gives no second cap: the base XP to pay, already added to `paid`. */
stock int Charge_PayCapped(StringMap paid, int account, int want, int cap)
{
	char key[16];
	IntToString(account, key, sizeof(key));
	int before = 0;
	paid.GetValue(key, before);
	int pay = Charge_CapXp(want, before, cap);
	if (pay > 0)
	{
		paid.SetValue(key, before + pay);
	}
	return pay;
}

// ---- special robots on normal servers (charge-guest.sp, #1589) ----

/** The tier for a roll of 1 to 100: `cursed` percent Cursed, `australium` percent Australium, the rest Overclocked. */
stock int Charge_GuestTier(int roll, int australium, int cursed, bool chaos)
{
	int purple = chaos ? cursed : 0; // Cursed robots are off: theirs are Overclocked too
	if (roll <= purple)
	{
		return CHARGE_CHAOS;
	}
	return roll <= purple + australium ? CHARGE_MEGA : CHARGE_OVER;
}

/** Health before the tier's factor: `base`, `perHuman` for each player in a team, times the server's `factor`. */
stock int Charge_GuestHealth(int humans, int base, int perHuman, float factor)
{
	int players = humans < 0 ? 0 : humans;
	float health = float(base + perHuman * players) * (factor < 1.0 ? 1.0 : factor);
	return health < 1.0 ? 1 : RoundToNearest(health);
}

/** The next special robot is due: `since` seconds without one, enough humans; interval 0 is never. */
stock bool Charge_GuestDue(float since, float interval, int humans, int minHumans)
{
	return interval > 0.0 && since >= interval && humans >= minHumans;
}

/** The tag a guest's bot carries from its order to its spawn: the tier, 10 more in a burst, 20 more from staff (#1715). */
stock int Charge_GuestTag(int tier, bool burst, bool staff)
{
	return tier + (burst ? 10 : 0) + (staff ? 20 : 0);
}

stock int Charge_GuestTagTier(int tag)
{
	return tag % 10;
}

stock bool Charge_GuestTagIsBurst(int tag)
{
	return tag % 20 >= 10;
}

/** Staff brought it (sm_specialrobot): it never counts for a contract. */
stock bool Charge_GuestTagIsStaff(int tag)
{
	return tag >= 20;
}
