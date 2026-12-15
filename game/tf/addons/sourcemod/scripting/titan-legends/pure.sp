// titan-legends: the pure part of the legend fight (no game state): class
// names, giant robot models, the weapon slot of an item, the legend picked to
// spawn, the per-hit cap and the health a kill reports. Included by
// titan-legends.sp before globals.sp, and by tests/test-titan-legends.sp,
// which runs these functions inside SourceMod. Needs <sourcemod> first.
// Classes are TFClassType values as int (1 scout … 9 engineer, 0 unknown),
// so this file does not need <tf2>.

/** Most damage one hit scores and deals (titan-seasonal/boss.sp MAX_BOSS_DAMAGE, contract LEGEND_HIT_CAP). */
#define LEGENDS_HIT_CAP 150.0
/** Largest robot a server may report as killed (contract LEGEND_ROBOT_MAX). */
#define LEGENDS_ROBOT_MAX 200000

/** API class keys (contract LEGEND_CLASSES), indexed by TFClassType. */
static const char g_sLegendClassKeys[][] =
{
	"", "scout", "sniper", "soldier", "demoman", "medic", "heavy", "pyro", "spy", "engineer"
};

/** Giant robot model of each class (the boss model where TF2 has one). */
static const char g_sLegendRobotModels[][] =
{
	"",
	"models/bots/scout_boss/bot_scout_boss.mdl",
	"models/bots/sniper/bot_sniper.mdl",
	"models/bots/soldier_boss/bot_soldier_boss.mdl",
	"models/bots/demo_boss/bot_demo_boss.mdl",
	"models/bots/medic/bot_medic.mdl",
	"models/bots/heavy_boss/bot_heavy_boss.mdl",
	"models/bots/pyro_boss/bot_pyro_boss.mdl",
	"models/bots/spy/bot_spy.mdl",
	"models/bots/engineer/bot_engineer.mdl"
};

#define LEGENDS_CLASS_SPY      8

/**
 * Law codes that hit the legend at the front, on every server (contract
 * isLegendPlayCode: the damage table of @hype/contracts/legends-damage and the
 * weak points). Not boss_damage: a hit on the robot is `legend:<legendId>`.
 */
static const char g_sLegendPlayCodes[][] =
{
	"kill", "assist", "capture_point", "capture_flag", "capture_block", "reset_bomb",
	"destroy_building", "revive_player", "destroy_tank", "heal",
	"kill_airborne", "headshot_damage", "kill_crit", "direct_projectile", "stun", "deflect", "ignite"
};

/** True for a Law code the server turns into damage on the front legend. */
bool Legends_IsPlayCode(const char[] code)
{
	for (int i = 0; i < sizeof(g_sLegendPlayCodes); i++)
	{
		if (StrEqual(code, g_sLegendPlayCodes[i]))
		{
			return true;
		}
	}
	return false;
}

/** Powers (contract LEGEND_POWERS), by key. */
enum
{
	LegendPower_None = 0,
	LegendPower_SentryNest,
	LegendPower_RocketJump,
	LegendPower_Barrage,
	LegendPower_ArrowVolley,
	LegendPower_RevengeCrits,
	LegendPower_Cloak,
	LegendPower_Kritzkrieg,
	LegendPower_Brawl,
	LegendPower_Mimic
};

static const char g_sLegendPowerKeys[][] =
{
	"none", "sentryNest", "rocketJump", "barrage", "arrowVolley", "revengeCrits", "cloak",
	"kritzkrieg", "brawl", "mimic"
};

/** Powers `mimic` may borrow: the ones that work with any class and any weapon. */
static const int g_iLegendMimicPowers[] =
{
	LegendPower_SentryNest, LegendPower_RocketJump, LegendPower_ArrowVolley,
	LegendPower_RevengeCrits, LegendPower_Cloak, LegendPower_Kritzkrieg, LegendPower_Brawl
};

static const char g_sLegendPowerNames[][] =
{
	"", "Sentry Nest", "Rocket Jump", "Barrage", "Arrow Volley", "Revenge Crits", "Cloak",
	"Kritzkrieg", "Brawl", "Mimic"
};

/** The power `mimic` borrows for a roll in [0, 1); never mimic or none. */
int Legends_MimicPower(float roll)
{
	int i = RoundToFloor(roll * float(sizeof(g_iLegendMimicPowers)));
	if (i < 0)
	{
		i = 0;
	}
	if (i >= sizeof(g_iLegendMimicPowers))
	{
		i = sizeof(g_iLegendMimicPowers) - 1;
	}
	return g_iLegendMimicPowers[i];
}

/** A power's name in plain words, for chat. */
void Legends_PowerName(int power, char[] name, int maxlen)
{
	strcopy(name, maxlen, power > 0 && power < sizeof(g_sLegendPowerNames) ? g_sLegendPowerNames[power] : "");
}

/** Power of an API power key; an unknown key is no power. */
int Legends_PowerFromKey(const char[] key)
{
	for (int i = 1; i < sizeof(g_sLegendPowerKeys); i++)
	{
		if (StrEqual(key, g_sLegendPowerKeys[i]))
		{
			return i;
		}
	}
	return LegendPower_None;
}

/** TFClassType (as int) of an API class key, 0 when unknown or empty. */
int Legends_ClassFromKey(const char[] key)
{
	for (int i = 1; i < sizeof(g_sLegendClassKeys); i++)
	{
		if (StrEqual(key, g_sLegendClassKeys[i], false))
		{
			return i;
		}
	}
	return 0;
}

/** Giant robot model of a class; false (empty) for an unknown class. */
bool Legends_RobotModel(int classType, char[] model, int maxlen)
{
	model[0] = '\0';
	if (classType <= 0 || classType >= sizeof(g_sLegendRobotModels))
	{
		return false;
	}
	strcopy(model, maxlen, g_sLegendRobotModels[classType]);
	return true;
}

/**
 * Weapon slot (GetPlayerWeaponSlot / TF2_RemoveWeaponSlot) of an item from its
 * loadout slot (tf_econ_data: 0 primary, 1 secondary, 2 melee, 4 building,
 * 5 pda, 6 pda2). The spy's revolver is a "secondary" item in weapon slot 0
 * and its sapper a "building" item in slot 1. -1 when the item is not a
 * weapon we hand out (cosmetic, action or taunt slots).
 */
int Legends_WeaponSlot(int classType, int loadoutSlot)
{
	if (classType == LEGENDS_CLASS_SPY)
	{
		switch (loadoutSlot)
		{
			case 1: return 0;
			case 4: return 1;
		}
	}
	switch (loadoutSlot)
	{
		case 0, 1, 2: return loadoutSlot;
		case 5: return 3;
		case 6: return 4;
	}
	return -1;
}

/** A MongoDB ObjectId (24 hex characters), the only legend id the API accepts. */
bool Legends_IsObjectId(const char[] id)
{
	int len = strlen(id);
	if (len != 24)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = id[i];
		if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')))
		{
			return false;
		}
	}
	return true;
}

/**
 * Index of the legend to spawn: among the candidates that can fight (a known
 * class and pool health left), the lowest slot above `lastSlot` (the legend
 * this server fought last), else the lowest slot, so a server rotates through
 * the awake legends wave after wave. -1 when none can fight.
 */
int Legends_PickIndex(const int[] slots, const bool[] canFight, int count, int lastSlot)
{
	int next = -1, lowest = -1;
	for (int i = 0; i < count; i++)
	{
		if (!canFight[i])
		{
			continue;
		}
		if (lowest == -1 || slots[i] < slots[lowest])
		{
			lowest = i;
		}
		if (slots[i] > lastSlot && (next == -1 || slots[i] < slots[next]))
		{
			next = i;
		}
	}
	return next != -1 ? next : lowest;
}

/** Base health of a class (TF2), 0 for an unknown class. */
int Legends_ClassBaseHealth(int classType)
{
	switch (classType)
	{
		case 3: return 200;
		case 4, 7: return 175;
		case 5: return 150;
		case 6: return 300;
		case 1, 2, 8, 9: return 125;
	}
	return 0;
}

/** One hit, capped at LEGENDS_HIT_CAP (never negative). */
float Legends_CapHit(float damage)
{
	if (damage < 0.0)
	{
		return 0.0;
	}
	return damage > LEGENDS_HIT_CAP ? LEGENDS_HIT_CAP : damage;
}

/** Damage a hit scores on the pool: the capped hit, at most the robot's health left. */
int Legends_Credit(float capped, int health)
{
	int points = RoundFloat(capped);
	if (points > health)
	{
		points = health;
	}
	return points < 0 ? 0 : points;
}

/**
 * Health of the robot on this server: the legend's robot health, never more
 * than the pool has left (so the robot holding the last points is the final
 * blow), at least 1, at most LEGENDS_ROBOT_MAX.
 */
int Legends_RobotHealth(int robotHealth, int poolHealth)
{
	int health = robotHealth < poolHealth ? robotHealth : poolHealth;
	if (health > LEGENDS_ROBOT_MAX)
	{
		health = LEGENDS_ROBOT_MAX;
	}
	return health < 1 ? 1 : health;
}

/**
 * `remaining` of `legend.killed`: the robot health no scored hit took. The
 * fatal hit records it (`fatalRemaining`, 0 when a player's hit emptied the
 * robot, its health when a kill trigger did); a death that skipped the damage
 * hooks (slay) reports the last known health. Clamped to [0, robotHealth].
 */
int Legends_Remaining(int fatalRemaining, int lastHealth, int robotHealth)
{
	int remaining = fatalRemaining >= 0 ? fatalRemaining : lastHealth;
	if (remaining > robotHealth)
	{
		remaining = robotHealth;
	}
	return remaining < 0 ? 0 : remaining;
}
