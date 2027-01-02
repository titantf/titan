// titan-robotweapons: pure rules of the weapons robots drop (#894). Which
// robots drop, how often, which weapons carry over, how much
// use a weapon takes before it breaks and its name with its wear. No game state
// here; tests in tests/test-titan-robotweapons.sp. The better odds of charged robots: kind-rules.sp.

#include <titan/found-weapon-rules>
#include <titan/weapon-rarity>
#include <titan/giant>

/** Where a dropped weapon came from. Legends drop their own (titan-legends, #863). */
enum RobotWeaponSource
{
	RobotWeaponSource_None = 0,
	RobotWeaponSource_Robot,
	RobotWeaponSource_Giant
};

/** Durability (uses) of a fresh weapon, by source. */
#define ROBOTWEAPON_DURABILITY_ROBOT 400
#define ROBOTWEAPON_DURABILITY_GIANT 900
/** The most a weapon can have, in percent of a fresh one: a Weapon Reinforcement Kit on titan.tf goes above 100 (#1844). */
#define ROBOTWEAPON_MOST_PERCENT 200
/**
 * How many times longer a weapon lasts than its durability alone says (#1843). It
 * costs 1 durability after this many counted shots or hits, and after this many
 * times 5 seconds in the hands. The durability itself stays, so a weapon that a
 * player owns already lasts longer too, at the same percentage.
 */
#define ROBOTWEAPON_LASTS         2
#define ROBOTWEAPON_WEAR_SECONDS  (5 * ROBOTWEAPON_LASTS)
/** Chat warnings when durability falls to these percentages. */
#define ROBOTWEAPON_WARN_LOW      25
#define ROBOTWEAPON_WARN_CRITICAL 10
/** Room for a weapon's name with its wear: the longest title and " (Reinforced 200%)". */
#define ROBOTWEAPON_LABEL_BYTES 116

/** One robot weapon: what it is, its stats and the durability left. */
enum struct RobotWeaponItem
{
	/** There is a weapon here (RobotWeapon_Move); a Legend's from the loadout has no durability. */
	bool here;
	int defindex;
	/** Weapon slot (GetPlayerWeaponSlot) it takes, the same for the robot and the player. */
	int slot;
	int classType;
	RobotWeaponSource source;
	/** Size it had on the robot (1.0 normal, #1422). */
	float scale;
	int attrCount;
	int attrs[TITAN_FOUND_ATTRS_MAX];
	float values[TITAN_FOUND_ATTRS_MAX];
	int durability;
	/** 0 = it never wears (a Legend's). */
	int maxDurability;
	/** Counted shots and hits, and seconds in the hands, since each last cost it 1 durability (#1843). */
	int uses;
	int held;
	/** Steam account whose titan inventory has it (0 = nobody's yet, TITAN_FOUND_NEVER_KEPT = never saved, #1348). */
	int keptBy;
	/** Number of its record while it is in a titan inventory (copies.sp, #1599), 0 = none. */
	int copy;
	/** Rolled when it dropped (#1656), and the robot that had it. */
	TitanWeaponTier tier;
	TitanWeaponRarity rarity;
	TitanWeaponRobot robot;
	/** A player had it: it comes with the rounds left in its clip (-1 = no clip), not with new ammo. */
	bool used;
	int clip;
	/** On the ground: the team of the player who let go of it, 0 = a robot's (#7016). */
	int team;
	char classname[64];
	char title[96];
	/** Its model on the ground. */
	char model[PLATFORM_MAX_PATH];
}

/**
 * The weapon goes from one place (the ground, a player's hands) to another,
 * with its stats and the durability left. `from` is empty after, so there is
 * only ever one of it. False when there is none, or `to` already has one.
 */
bool RobotWeapon_Move(RobotWeaponItem from, RobotWeaponItem to)
{
	if (!from.here || to.here)
	{
		return false;
	}
	to = from;
	from.here = false;
	return true;
}

/**
 * The robot's source, or None when it drops nothing: humans, Sentry Busters
 * and legend robots (titan-legends names them "Legend <numeral> · <name>" and
 * drops their signature weapon itself).
 */
RobotWeaponSource RobotWeapon_SourceOf(bool bot, bool giant, bool buster, const char[] name)
{
	if (!bot || buster || RobotWeapon_IsLegendName(name))
	{
		return RobotWeaponSource_None;
	}
	return giant ? RobotWeaponSource_Giant : RobotWeaponSource_Robot;
}

/** A titan-legends robot ("Legend IV · The Larper"), by the name it gives the bot. */
bool RobotWeapon_IsLegendName(const char[] name)
{
	return StrContains(name, "Legend ") == 0 && StrContains(name, "·") != -1;
}

/** The drop chance (0-1) of a source; `robot` and `giant` are the convar values. */
float RobotWeapon_Chance(RobotWeaponSource source, float robot, float giant)
{
	switch (source)
	{
		case RobotWeaponSource_Robot: return RobotWeapon_Clamp01(robot);
		case RobotWeaponSource_Giant: return RobotWeapon_Clamp01(giant);
	}
	return 0.0;
}

static float RobotWeapon_Clamp01(float value)
{
	return value < 0.0 ? 0.0 : (value > 1.0 ? 1.0 : value);
}

/** The size a dropped weapon keeps (#1422): a giant's own (`robotScale`), a regular robot's is normal. */
float RobotWeapon_ScaleOf(RobotWeaponSource source, float robotScale)
{
	return source == RobotWeaponSource_Giant ? Titan_GiantWeaponScale(robotScale) : 1.0;
}

/** Durability of a fresh weapon from `source`: giant weapons last longer. */
int RobotWeapon_MaxDurability(RobotWeaponSource source)
{
	return source == RobotWeaponSource_Giant ? ROBOTWEAPON_DURABILITY_GIANT : ROBOTWEAPON_DURABILITY_ROBOT;
}

/** One counted shot or hit with the weapon: the durability it costs, 0 or 1. The weapon counts, so a switch or a drop saves nothing. */
int RobotWeapon_CountUse(RobotWeaponItem item)
{
	item.uses++;
	if (item.uses < ROBOTWEAPON_LASTS)
	{
		return 0;
	}
	item.uses = 0;
	return 1;
}

/** One more second in the hands: the durability it costs, 0 or 1. */
int RobotWeapon_CountSecond(RobotWeaponItem item)
{
	item.held++;
	if (item.held < ROBOTWEAPON_WEAR_SECONDS)
	{
		return 0;
	}
	item.held = 0;
	return 1;
}

/** The most durability a weapon with `max` when new can have. */
int RobotWeapon_Most(int max)
{
	return max * ROBOTWEAPON_MOST_PERCENT / 100;
}

/** Durability left as a whole percentage, above 100 when reinforced; a weapon with any left shows at least 1. */
int RobotWeapon_Percent(int left, int max)
{
	if (max <= 0 || left <= 0)
	{
		return 0;
	}
	int percent = left * 100 / max;
	if (percent > ROBOTWEAPON_MOST_PERCENT)
	{
		return ROBOTWEAPON_MOST_PERCENT;
	}
	return percent < 1 ? 1 : percent;
}

/**
 * What a custom weapon is called wherever it is seen (#1661): its name with the
 * durability left, "Soldier's Rocket Launcher (80%)", or "(Reinforced 150%)" with
 * more than a fresh one has (#1844). One that never wears (a Legend's) has its name
 * alone.
 */
void RobotWeapon_Label(const char[] title, int left, int max, char[] label, int maxlen)
{
	if (max <= 0)
	{
		strcopy(label, maxlen, title);
		return;
	}
	Format(label, maxlen, "%s (%s%d%%)", title, left > max ? "Reinforced " : "", RobotWeapon_Percent(left, max));
}

/** The warning threshold crossed going from `before` to `after` percent: 25, 10 or 0 for none. */
int RobotWeapon_WarningCrossed(int before, int after)
{
	if (before > ROBOTWEAPON_WARN_CRITICAL && after <= ROBOTWEAPON_WARN_CRITICAL && after > 0)
	{
		return ROBOTWEAPON_WARN_CRITICAL;
	}
	if (before > ROBOTWEAPON_WARN_LOW && after <= ROBOTWEAPON_WARN_LOW && after > ROBOTWEAPON_WARN_CRITICAL)
	{
		return ROBOTWEAPON_WARN_LOW;
	}
	return 0;
}

/**
 * A weapon a player holds and uses: a tf_weapon_* entity (or the all-class
 * saxxy), not a wearable, builder, sapper, PDA or invisibility watch.
 */
bool RobotWeapon_IsHoldable(const char[] classname)
{
	if (StrEqual(classname, "saxxy"))
	{
		return true;
	}
	if (StrContains(classname, "tf_weapon_") != 0)
	{
		return false;
	}
	return !StrEqual(classname, "tf_weapon_builder") && !StrEqual(classname, "tf_weapon_sapper")
		&& !StrEqual(classname, "tf_weapon_invis") && StrContains(classname, "tf_weapon_pda") != 0;
}

/**
 * The team of who died is the robots' one: `humans` is the players' side (Titan_HumanTeam),
 * RED, or BLU when Attack on Teufort has them there and the robots are on RED (#4887).
 */
bool RobotWeapon_IsRobotSide(int team, int humans)
{
	return team == (humans == 3 ? 2 : 3);
}

/**
 * Whether a player may pick up the weapon: alive, a human on the players' side
 * (`humans`) of the robot's class. One they hold already goes to the ground for it (#1348).
 */
bool RobotWeapon_CanPick(int playerClass, int weaponClass, int team, int humans, bool alive, bool bot)
{
	return alive && !bot && team == humans && weaponClass >= 1 && weaponClass <= 9 && playerClass == weaponClass;
}

/** Where the weapon came from, as the titan inventory names it (`items.weapon.keep`). */
void RobotWeapon_SourceName(RobotWeaponSource source, char[] name, int maxlen)
{
	strcopy(name, maxlen, source == RobotWeaponSource_Giant ? "giant" : "robot");
}

/** The source the titan inventory names; None for a Legend's weapon, which never wears (#1349). */
RobotWeaponSource RobotWeapon_SourceOfName(const char[] name)
{
	if (StrEqual(name, "giant"))
	{
		return RobotWeaponSource_Giant;
	}
	// Found while playing or out of a chest (#1838): it wears as a robot's weapon does.
	bool wears = StrEqual(name, "robot") || StrEqual(name, "find") || StrEqual(name, "chest");
	return wears ? RobotWeaponSource_Robot : RobotWeaponSource_None;
}

/**
 * The weapon was kept on an x1000 server and has its stats: there a Legend's
 * weapon has the server's own x1000 stats too (titan-legends, stats.sp). On a
 * normal server the loadout does not give it (#1349).
 */
bool RobotWeapon_IsX1000(const RobotWeaponItem item)
{
	for (int i = 0; i < item.attrCount; i++)
	{
		float value = item.values[i];
		switch (item.attrs[i])
		{
			case 542, 2014, 2025: continue; // gold (#1830) and the killstreak look
			case 1, 2, 476: // damage
			{
				if (value >= 10.0)
				{
					return true;
				}
			}
			case 3, 4, 76, 78: // clip and carried ammo
			{
				if (item.source == RobotWeaponSource_None && value >= 10.0)
				{
					return true;
				}
			}
			case 107: // move speed (the Escape Plan has nothing else)
			{
				if (value >= 5.0)
				{
					return true;
				}
			}
			case 6, 256: // time between shots, airblasts (a wrench, a flamethrower); a Legend's own is 0.4
			{
				if (item.source == RobotWeaponSource_None && value > 0.0 && value < 0.2)
				{
					return true;
				}
			}
		}
		if (item.source == RobotWeaponSource_None && (value < 0.0 || value >= 50.0))
		{
			return true;
		}
	}
	return false;
}

/** The weapon's rarity by its tier and stats (#1656): once, when it drops. The one from a Legend is Legendary at least. */
void RobotWeapon_SetRarity(RobotWeaponItem item)
{
	item.rarity = TitanRarity_OfWeapon(item.tier, item.source == RobotWeaponSource_None, item.attrs, item.values, item.attrCount);
}

/** Killstreak sheen of the drop: Deadly Daffodil for robots, Hot Rod for giants. */
int RobotWeapon_Sheen(RobotWeaponSource source)
{
	return source == RobotWeaponSource_Giant ? 7 : 2;
}
