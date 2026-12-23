// tf2x1000: the maths of the boost for a weapon picked up in the fight
// (titantf/titan#1601). No engine calls, so tests/test-tf2x1000-boost.sp covers it.
//
// The weapon has its own stats (a robot's, a giant's, a Legend's) and gets those
// of the x1000 list on top. No stat gets worse: the better value stays. Damage is
// the one that multiplies (a giant's x3 still counts), up to the limits written
// at the top of configs/x1000.mvm.txt, on the total. A weapon that the list itself
// takes over a limit gets exactly what the list gives.

/** Most damage of one hit on one robot, and a second: with a gun or in melee, with splash. */
#define BOOST_MOST_HIT        6000.0
#define BOOST_MOST_SECOND     3000.0
#define BOOST_MOST_SPLASH     2000.0
/** One server tick: no weapon attacks faster. */
#define BOOST_TICK            0.015

/** Which value of a stat is the better one. */
enum BoostStat
{
	BoostStat_Unknown = 0,  // a switch, or part of how the weapon works: its own value stays, else the list's
	BoostStat_LowFactor,    // a factor (none = 1), lower is better
	BoostStat_HighFactor,   // a factor (none = 1), higher is better
	BoostStat_LowNumber,    // an amount (none = 0), lower is better
	BoostStat_HighNumber    // an amount (none = 0), higher is better
};

/** The stats that damage, attack speed and the clip are made of: TF2 multiplies those of one kind. */
enum
{
	BoostPart_Factor = 0,   // the list's damage factor
	BoostPart_Damage,       // the one a robot has and the upgrade station raises
	BoostPart_DamageLess,
	BoostPart_Rate,
	BoostPart_RateHidden,
	BoostPart_RateMore,
	BoostPart_Bullets,
	BoostPart_Clip,
	BoostPart_ClipLess,
	BoostPart_ClipHidden,
	BoostPart_Count
};

static const char BOOST_PARTS[][] =
{
	"damage bonus HIDDEN",
	"damage bonus",
	"damage penalty",
	"fire rate bonus",
	"fire rate bonus HIDDEN",
	"fire rate penalty",
	"bullets per shot bonus",
	"clip size bonus",
	"clip size penalty",
	"clip size penalty HIDDEN"
};

static const char BOOST_LOW_FACTORS[][] =
{
	"fire rate bonus",
	"fire rate bonus HIDDEN",
	"fire rate penalty",
	"fire rate bonus with reduced health",
	"rocketjump attackrate bonus",
	"Reload time decreased",
	"faster reload rate",
	"reload time increased hidden",
	"weapon spread bonus",
	"spread penalty",
	"deploy time decreased",
	"single wep deploy time decreased",
	"single wep deploy time increased",
	"single wep holster time increased",
	"minigun spinup time decreased",
	"minigun spinup time increased",
	"effect bar recharge rate increased",
	"stickybomb charge rate",
	"mult airblast refire time",
	"airblast cost decreased",
	"airblast cost increased",
	"dmg taken increased",
	"dmg taken from blast increased",
	"dmg taken from blast reduced",
	"dmg taken from bullets increased",
	"dmg taken from crit reduced",
	"dmg taken from fire increased",
	"dmg taken from fire reduced",
	"dmg taken from fire reduced on active",
	"dmg from melee increased",
	"dmg from ranged reduced",
	"energy buff dmg taken multiplier",
	"SET BONUS: dmg from sentry reduced",
	"blast dmg to self increased",
	"rocket jump damage reduction",
	"damage force reduction",
	"airblast vulnerability multiplier",
	"airblast vulnerability multiplier hidden",
	"mult cloak meter consume rate"
};

static const char BOOST_HIGH_FACTORS[][] =
{
	"bullets per shot bonus",
	"clip size bonus",
	"clip size penalty",
	"clip size penalty HIDDEN",
	"maxammo primary increased",
	"maxammo primary reduced",
	"maxammo secondary increased",
	"maxammo secondary reduced",
	"maxammo grenades1 increased",
	"hidden primary max ammo bonus",
	"Projectile speed increased",
	"Projectile speed increased HIDDEN",
	"Blast radius increased",
	"Blast radius decreased",
	"heal rate bonus",
	"ubercharge rate bonus",
	"overheal penalty",
	"overheal fill rate reduced",
	"SRifle Charge rate increased",
	"move speed bonus",
	"move speed penalty",
	"aiming movespeed increased",
	"aiming movespeed decreased",
	"melee range multiplier",
	"charge recharge rate increased",
	"charge impact damage increased",
	"health from packs increased",
	"health from healers reduced",
	"lunchbox healing decreased",
	"mult_health_fromhealers_penalty_active",
	"mult_patient_overheal_penalty_active",
	"reduced_healing_from_medics",
	"weapon burn dmg increased",
	"weapon burn dmg reduced",
	"airblast pushback scale",
	"airblast vertical pushback scale",
	"increase buff duration HIDDEN",
	"Construction rate increased",
	"Repair rate decreased",
	"metal_pickup_decreased",
	"engy sentry damage bonus",
	"engy building health bonus",
	"engy dispenser radius increased"
};

static const char BOOST_LOW_NUMBERS[][] =
{
	"sticky arm time bonus",
	"sticky arm time penalty"
};

static const char BOOST_HIGH_NUMBERS[][] =
{
	"max health additive bonus",
	"max health additive penalty",
	"health regen",
	"health drain",
	"heal on kill",
	"restore health on kill",
	"heal on hit for rapidfire",
	"health on radius damage",
	"bleeding duration",
	"speed_boost_on_hit",
	"speed_boost_on_kill",
	"critboost on kill",
	"add onhit addammo",
	"add uber charge on hit",
	"add cloak on hit",
	"add cloak on kill",
	"clipsize increase on kill",
	"charge time increased",
	"max pipebombs increased",
	"uber duration bonus",
	"rage on kill",
	"rage on assists"
};

/*
 * What an unchanged weapon does to one robot: damage of a hit (all pellets, a
 * full sniper charge), seconds between two attacks, splash (1) or not. By the
 * start of the class name, so a longer name comes before its shorter one.
 */
static const char BOOST_WEAPONS[][] =
{
	"tf_weapon_scattergun",
	"tf_weapon_soda_popper",
	"tf_weapon_pep_brawler_blaster",
	"tf_weapon_handgun_scout_primary",
	"tf_weapon_handgun_scout_secondary",
	"tf_weapon_shotgun_building_rescue",
	"tf_weapon_shotgun",
	"tf_weapon_sentry_revenge",
	"tf_weapon_rocketlauncher_fireball",
	"tf_weapon_rocketlauncher",
	"tf_weapon_particle_cannon",
	"tf_weapon_raygun",
	"tf_weapon_drg_pomson",
	"tf_weapon_grenadelauncher",
	"tf_weapon_cannon",
	"tf_weapon_pipebomblauncher",
	"tf_weapon_flamethrower",
	"tf_weapon_flaregun",
	"tf_weapon_minigun",
	"tf_weapon_sniperrifle",
	"tf_weapon_compound_bow",
	"tf_weapon_crossbow",
	"tf_weapon_smg",
	"tf_weapon_charged_smg",
	"tf_weapon_revolver",
	"tf_weapon_pistol",
	"tf_weapon_mechanical_arm",
	"tf_weapon_syringegun_medic",
	"tf_weapon_cleaver",
	"tf_weapon_knife",
	"tf_weapon_bat",
	"tf_weapon_stickbomb",
	"tf_weapon_sword",
	"tf_weapon_katana",
	"tf_weapon_bottle",
	"tf_weapon_fists",
	"tf_weapon_wrench",
	"tf_weapon_robot_arm",
	"tf_weapon_bonesaw",
	"tf_weapon_shovel",
	"tf_weapon_fireaxe",
	"tf_weapon_club",
	"tf_weapon_slap",
	"tf_weapon_breakable_sign",
	"saxxy"
};

static const float BOOST_WEAPON_STATS[][3] =
{
	{ 60.0, 0.625, 0.0 },   // scattergun
	{ 60.0, 0.625, 0.0 },   // soda_popper
	{ 60.0, 0.625, 0.0 },   // pep_brawler_blaster
	{ 48.0, 0.36, 0.0 },    // handgun_scout_primary
	{ 15.0, 0.15, 0.0 },    // handgun_scout_secondary
	{ 40.0, 0.625, 0.0 },   // shotgun_building_rescue
	{ 60.0, 0.625, 0.0 },   // shotgun
	{ 60.0, 0.625, 0.0 },   // sentry_revenge
	{ 30.0, 0.8, 0.0 },     // rocketlauncher_fireball
	{ 90.0, 0.8, 1.0 },     // rocketlauncher
	{ 90.0, 0.8, 1.0 },     // particle_cannon
	{ 20.0, 0.8, 0.0 },     // raygun
	{ 60.0, 0.8, 0.0 },     // drg_pomson
	{ 100.0, 0.6, 1.0 },    // grenadelauncher
	{ 100.0, 0.6, 1.0 },    // cannon
	{ 120.0, 0.6, 1.0 },    // pipebomblauncher
	{ 12.75, 0.075, 0.0 },  // flamethrower
	{ 30.0, 2.0, 0.0 },     // flaregun
	{ 36.0, 0.1, 0.0 },     // minigun
	{ 150.0, 1.5, 0.0 },    // sniperrifle
	{ 120.0, 1.94, 0.0 },   // compound_bow
	{ 75.0, 1.6, 0.0 },     // crossbow
	{ 8.0, 0.1, 0.0 },      // smg
	{ 8.0, 0.1, 0.0 },      // charged_smg
	{ 40.0, 0.5, 0.0 },     // revolver
	{ 15.0, 0.15, 0.0 },    // pistol
	{ 10.0, 0.15, 0.0 },    // mechanical_arm
	{ 10.0, 0.1, 0.0 },     // syringegun_medic
	{ 50.0, 0.8, 0.0 },     // cleaver
	{ 40.0, 0.8, 0.0 },     // knife
	{ 35.0, 0.5, 0.0 },     // bat
	{ 75.0, 0.8, 1.0 },     // stickbomb
	{ 65.0, 0.8, 0.0 },     // sword
	{ 65.0, 0.8, 0.0 },     // katana
	{ 65.0, 0.8, 0.0 },     // bottle
	{ 65.0, 0.8, 0.0 },     // fists
	{ 65.0, 0.8, 0.0 },     // wrench
	{ 65.0, 0.8, 0.0 },     // robot_arm
	{ 65.0, 0.8, 0.0 },     // bonesaw
	{ 65.0, 0.8, 0.0 },     // shovel
	{ 65.0, 0.8, 0.0 },     // fireaxe
	{ 65.0, 0.8, 0.0 },     // club
	{ 65.0, 0.8, 0.0 },     // slap
	{ 65.0, 0.8, 0.0 },     // breakable_sign
	{ 65.0, 0.8, 0.0 }      // saxxy
};

/** The BoostPart_ of an attribute, -1 for any other. */
int Boost_PartOf(const char[] attribute)
{
	for(int i; i < BoostPart_Count; i++)
	{
		if(StrEqual(attribute, BOOST_PARTS[i], false))
		{
			return i;
		}
	}
	return -1;
}

void Boost_PartName(int part, char[] name, int maxlen)
{
	strcopy(name, maxlen, BOOST_PARTS[part]);
}

BoostStat Boost_StatOf(const char[] attribute)
{
	for(int i; i < sizeof(BOOST_LOW_FACTORS); i++)
	{
		if(StrEqual(attribute, BOOST_LOW_FACTORS[i], false))
		{
			return BoostStat_LowFactor;
		}
	}
	for(int i; i < sizeof(BOOST_HIGH_FACTORS); i++)
	{
		if(StrEqual(attribute, BOOST_HIGH_FACTORS[i], false))
		{
			return BoostStat_HighFactor;
		}
	}
	for(int i; i < sizeof(BOOST_LOW_NUMBERS); i++)
	{
		if(StrEqual(attribute, BOOST_LOW_NUMBERS[i], false))
		{
			return BoostStat_LowNumber;
		}
	}
	for(int i; i < sizeof(BOOST_HIGH_NUMBERS); i++)
	{
		if(StrEqual(attribute, BOOST_HIGH_NUMBERS[i], false))
		{
			return BoostStat_HighNumber;
		}
	}
	return BoostStat_Unknown;
}

/** The value of a weapon without the attribute. */
float Boost_None(BoostStat stat)
{
	return (stat == BoostStat_LowNumber || stat == BoostStat_HighNumber) ? 0.0 : 1.0;
}

/**
 * Does the list's value replace the weapon's? `own` is what the weapon has now,
 * `has` whether it got that from its robot (false: from its item, or none).
 */
bool Boost_TakesList(BoostStat stat, float own, bool has, float list)
{
	switch(stat)
	{
		case BoostStat_LowFactor, BoostStat_LowNumber:
		{
			return list < own;
		}
		case BoostStat_HighFactor, BoostStat_HighNumber:
		{
			return list > own;
		}
	}
	return !has;
}

/** The row of a weapon class, -1 for one that does no damage (or a new one). */
int Boost_WeaponOf(const char[] classname)
{
	for(int i; i < sizeof(BOOST_WEAPONS); i++)
	{
		if(strncmp(classname, BOOST_WEAPONS[i], strlen(BOOST_WEAPONS[i])) == 0)
		{
			return i;
		}
	}
	return -1;
}

/** Seconds between two attacks at a rate factor; 0 and below is every tick, as in the lists. */
float Boost_Seconds(float seconds, float rate)
{
	seconds *= rate;
	return seconds > BOOST_TICK ? seconds : BOOST_TICK;
}

/**
 * The damage factor before the limits. `list` is what the list alone gives,
 * `own` what the weapon has now, `robot` what its robot added to the normal item
 * (without the list's own attribute, "damage bonus HIDDEN": a copy of an x1000
 * weapon does not get the list's factor twice).
 */
float Boost_Combine(float list, float own, float robot)
{
	float both = robot > 1.0 ? list * robot : list;
	return both > own ? both : own;
}

/**
 * The damage factor within the limits. `row` is Boost_WeaponOf; rate and bullets
 * are the factors the weapon ends up with, the list ones those of the list alone.
 */
float Boost_Cap(int row, float factor, float rate, float bullets, float list, float listRate, float listBullets)
{
	if(row < 0)
	{
		return factor < list ? factor : list;
	}
	float damage = BOOST_WEAPON_STATS[row][0];
	float seconds = BOOST_WEAPON_STATS[row][1];
	float mostSecond = BOOST_WEAPON_STATS[row][2] > 0.0 ? BOOST_MOST_SPLASH : BOOST_MOST_SECOND;
	float mostHit = BOOST_MOST_HIT;

	float listHit = damage * list * (listBullets > 0.0 ? listBullets : 1.0);
	if(listHit > mostHit)
	{
		mostHit = listHit;
	}
	float listSecond = listHit / Boost_Seconds(seconds, listRate);
	if(listSecond > mostSecond)
	{
		mostSecond = listSecond;
	}

	float most = mostSecond * Boost_Seconds(seconds, rate);
	if(most > mostHit)
	{
		most = mostHit;
	}
	most /= damage * (bullets > 0.0 ? bullets : 1.0);
	return factor < most ? factor : most;
}
