// Weapons found in the fight (titantf/titan#1348): the pure rules
// titan-robotweapons and titan-legends share. When a weapon on the ground is in
// reach of the pickup key, one weapon per slot (#1682), which boots, shields and
// backpacks take up a weapon's place, which of its attributes are stats, its tier
// (#1656), and what a found weapon is called. No game state here; tests in
// tests/test-titan-robotweapons.sp.
#if defined _titan_found_weapon_rules_included
 #endinput
#endif
#define _titan_found_weapon_rules_included

#include <titan/common/utf8>

/** The pickup key reaches a weapon this far from the player's eyes (as TF2's own), when they look about at it. */
#define TITAN_FOUND_LOOK_RANGE 150.0
#define TITAN_FOUND_LOOK_DOT   0.8
/** It reaches one this close to the player's body wherever they look. */
#define TITAN_FOUND_BODY_RANGE 80.0
/** Most attributes TF2Attrib_ListDefIndices names of one weapon. */
#define TITAN_FOUND_LISTED     20
/** Most item attributes a found weapon carries (its stats, its killstreak look and gold; the event takes 32). */
#define TITAN_FOUND_ATTRS_MAX  23
/** Its stats: the look and the gold (TitanFound_AddLook, TitanFound_AddGold) always have room after them. */
#define TITAN_FOUND_STATS_MAX  (TITAN_FOUND_ATTRS_MAX - 3)
/** The event takes values up to this, up and down. */
#define TITAN_FOUND_VALUE_MAX  1000000.0
/** `keptBy` of a weapon that is never saved: an admin's test copy, a Legend without loot. */
#define TITAN_FOUND_NEVER_KEPT -1
/**
 * What a weapon brings along besides its own stats, rolled once when it drops
 * (#1656, #1657): base nothing, mythic the robot's attributes, exotic also the
 * robot's health, size and model.
 */
enum TitanWeaponTier
{
	TitanWeaponTier_Base = 0,
	TitanWeaponTier_Mythic,
	TitanWeaponTier_Exotic
};

/** The shares of the tiers when their convars are not there (titan_robotweapons_tier_*). */
#define TITAN_TIER_SHARE_BASE   70.0
#define TITAN_TIER_SHARE_MYTHIC 20.0
#define TITAN_TIER_SHARE_EXOTIC 10.0

/** The inventory takes a robot's size and health in these bounds. */
#define TITAN_ROBOT_SCALE_MIN  0.1
#define TITAN_ROBOT_SCALE_MAX  10.0
#define TITAN_ROBOT_HEALTH_MAX 10000000
/** And the wave a weapon dropped in from 1 to this. */
#define TITAN_FOUND_WAVE_MAX   999
/** The site's code for an item it keeps now and adds later, when the server's reward budget has room (#3690). */
#define TITAN_FOUND_LATER_CODE "BUDGET_HELD"

/**
 * The robot that dropped a weapon, as it was when it died (#1656). It goes with
 * the weapon for every tier; the tier decides what the holder gets from it.
 */
enum struct TitanWeaponRobot
{
	/** 0 = nothing known of it (a test copy, a weapon from before #1656). */
	int health;
	float scale;
	/** Its own player attributes, not the weapon's. */
	int attrCount;
	int attrs[TITAN_FOUND_LISTED];
	float values[TITAN_FOUND_LISTED];
	char model[160];
	/** Where it dropped (#1652): who carried it ("" = not known), the mission's file name and the wave (0 = none). */
	char name[96];
	char mission[128];
	int wave;
}

/** Most of a title that is the name of who dropped the weapon (bytes). */
#define TITAN_FOUND_OWNER      60

/** The slots a found weapon can take: primary, secondary, melee. A player has at most one in each (#1682). */
#define TITAN_FOUND_SLOTS      3
#define TITAN_FOUND_PRIMARY    0
#define TITAN_FOUND_MELEE      2

/** `slot` is one a found weapon can take. */
stock bool TitanFound_IsSlot(int slot)
{
	return slot >= 0 && slot < TITAN_FOUND_SLOTS;
}

/** The place of the player's found weapon of `slot` in a list of (MAXPLAYERS + 1) * TITAN_FOUND_SLOTS. */
stock int TitanFound_At(int client, int slot)
{
	return client * TITAN_FOUND_SLOTS + slot;
}

/** `slot` as one bit, for a set of slots. */
stock int TitanFound_SlotBit(int slot)
{
	return TitanFound_IsSlot(slot) ? 1 << slot : 0;
}

/** With the weapon of slot `taken` the player has a found primary and a found melee; `slots` is every slot with one. */
stock bool TitanFound_IsPair(int slots, int taken)
{
	int pair = TitanFound_SlotBit(TITAN_FOUND_PRIMARY) | TitanFound_SlotBit(TITAN_FOUND_MELEE);
	return (slots & pair) == pair && (TitanFound_SlotBit(taken) & pair) != 0;
}

/**
 * How well a weapon is in reach of the pickup key: the highest is the one the
 * player means, -1.0 is out of reach. `dot` is 1.0 when they look straight at
 * it, and one they look at comes before one at their feet.
 */
stock float TitanFound_Score(float fromEyes, float dot, float fromBody)
{
	if (fromEyes <= TITAN_FOUND_LOOK_RANGE && dot >= TITAN_FOUND_LOOK_DOT)
	{
		return 100.0 + dot * 100.0;
	}
	return fromBody <= TITAN_FOUND_BODY_RANGE ? TITAN_FOUND_BODY_RANGE - fromBody : -1.0;
}

/**
 * The weapon slot (0 primary, 1 secondary) a worn item takes up, -1 for one that
 * takes none (hats). TF2 takes these off with a new loadout only, so the player
 * would keep their health and speed next to a weapon in the same slot.
 */
stock int TitanFound_WornSlot(int defindex)
{
	switch (defindex)
	{
		case 405, 608: return 0;              // Demoman: Ali Baba's Wee Booties, Bootlegger
		case 131, 406, 1099, 1144: return 1;  // Demoman: Chargin' Targe, Splendid Screen, Tide Turner
		case 133, 444: return 1;              // Soldier: Gunboats, Mantreads
		case 57, 231, 642: return 1;          // Sniper: Razorback, Darwin's Danger Shield, Cozy Camper
	}
	return -1;
}

/**
 * An attribute of the dropped weapon goes along with its exact value: every plain
 * number. `type` is its `attribute_type` in TF2's item schema; a text attribute
 * holds the address of that text, not a number, so it must never be copied.
 * `integer` ones (counters, war paints) are no stats either.
 */
stock bool TitanFound_IsStat(int attr, const char[] type, bool integer, float value)
{
	return attr > 0 && !integer && (type[0] == '\0' || StrEqual(type, "float") || StrEqual(type, "default"))
		&& value >= -TITAN_FOUND_VALUE_MAX && value <= TITAN_FOUND_VALUE_MAX;
}

/** Looks, no stats: the killstreak sheen and tier, which a found weapon gets of its own (TitanFound_AddLook), and the gold item style (542) of an Australium robot's weapon (#1763, TitanFound_AddGold). */
stock bool TitanFound_IsLook(int attr)
{
	return attr == 542 || attr == 2014 || attr == 2025;
}

/** The tier of a `roll` (0 to 1): each share is its part of the three together. All 0 is base. */
stock TitanWeaponTier TitanFound_TierOf(float roll, float base, float mythic, float exotic)
{
	base = base > 0.0 ? base : 0.0;
	mythic = mythic > 0.0 ? mythic : 0.0;
	exotic = exotic > 0.0 ? exotic : 0.0;
	float at = roll * (base + mythic + exotic);
	if (exotic > 0.0 && at >= base + mythic)
	{
		return TitanWeaponTier_Exotic;
	}
	return mythic > 0.0 && at >= base ? TitanWeaponTier_Mythic : TitanWeaponTier_Base;
}

/** The tier as the titan inventory names it (`items.weapon.keep`). */
stock void TitanFound_TierName(TitanWeaponTier tier, char[] name, int maxlen)
{
	static const char names[][] = { "base", "mythic", "exotic" };
	strcopy(name, maxlen, names[view_as<int>(tier)]);
}

/** The tier the site names; base for one it does not know, or none (a weapon from before tiers). */
stock TitanWeaponTier TitanFound_TierOfName(const char[] name)
{
	if (StrEqual(name, "mythic"))
	{
		return TitanWeaponTier_Mythic;
	}
	return StrEqual(name, "exotic") ? TitanWeaponTier_Exotic : TitanWeaponTier_Base;
}

/** Hold a robot's size and health to what the inventory takes. One without health or a model is not known. */
stock void TitanFound_LimitRobot(TitanWeaponRobot robot)
{
	if (robot.health <= 0 || robot.model[0] == '\0')
	{
		robot.health = 0;
		return;
	}
	robot.health = robot.health > TITAN_ROBOT_HEALTH_MAX ? TITAN_ROBOT_HEALTH_MAX : robot.health;
	if (robot.scale < TITAN_ROBOT_SCALE_MIN)
	{
		robot.scale = TITAN_ROBOT_SCALE_MIN;
	}
	else if (robot.scale > TITAN_ROBOT_SCALE_MAX)
	{
		robot.scale = TITAN_ROBOT_SCALE_MAX;
	}
}

/** Add the killstreak look (specialized, with this sheen) to a weapon's attributes. Returns the new count. */
stock int TitanFound_AddLook(int[] attrs, float[] values, int count, int maxlen, int sheen)
{
	if (count + 2 > maxlen)
	{
		return count;
	}
	attrs[count] = 2025; // killstreak tier
	values[count] = 2.0;
	attrs[count + 1] = 2014; // killstreak sheen
	values[count + 1] = float(sheen);
	return count + 2;
}

/** Add TF2's own gold (the item style) of an Australium robot's weapon, whose item number is a gold one (titan/gold-items, #1830). Returns the new count. */
stock int TitanFound_AddGold(int[] attrs, float[] values, int count, int maxlen)
{
	if (count >= maxlen)
	{
		return count;
	}
	attrs[count] = 542;
	values[count] = 1.0;
	return count + 1;
}

/** The weapon has that gold. */
stock bool TitanFound_IsGold(const int[] attrs, const float[] values, int count)
{
	for (int i = 0; i < count; i++)
	{
		if (attrs[i] == 542 && values[i] == 1.0)
		{
			return true;
		}
	}
	return false;
}

/** The item number the site knows a weapon by: TF2's stock bat is 0, the same bat as 190. */
stock int TitanFound_KeptDefindex(int defindex)
{
	return defindex == 0 ? 190 : defindex;
}

/** The weapon in words from its entity class ("tf_weapon_rocketlauncher" -> "Rocket Launcher"). */
stock void TitanFound_KindName(const char[] classname, char[] name, int maxlen)
{
	// The first that fits counts, so a longer class comes before the one it starts with.
	static const char kinds[][][] = {
		{ "tf_weapon_rocketlauncher_directhit", "Direct Hit" },
		{ "tf_weapon_rocketlauncher_airstrike", "Air Strike" },
		{ "tf_weapon_rocketlauncher_fireball", "Dragon's Fury" },
		{ "tf_weapon_rocketlauncher", "Rocket Launcher" },
		{ "tf_weapon_particle_cannon", "Cow Mangler" },
		{ "tf_weapon_grenadelauncher", "Grenade Launcher" },
		{ "tf_weapon_cannon", "Loose Cannon" },
		{ "tf_weapon_pipebomblauncher", "Stickybomb Launcher" },
		{ "tf_weapon_minigun", "Minigun" },
		{ "tf_weapon_flamethrower", "Flamethrower" },
		{ "tf_weapon_flaregun", "Flare Gun" },
		{ "tf_weapon_scattergun", "Scattergun" },
		{ "tf_weapon_soda_popper", "Soda Popper" },
		{ "tf_weapon_pep_brawler_blaster", "Baby Face's Blaster" },
		{ "tf_weapon_handgun_scout_primary", "Shortstop" },
		{ "tf_weapon_handgun_scout_secondary", "Winger" },
		{ "tf_weapon_sniperrifle", "Sniper Rifle" },
		{ "tf_weapon_compound_bow", "Huntsman" },
		{ "tf_weapon_crossbow", "Crusader's Crossbow" },
		{ "tf_weapon_syringegun_medic", "Syringe Gun" },
		{ "tf_weapon_medigun", "Medi Gun" },
		{ "tf_weapon_revolver", "Revolver" },
		{ "tf_weapon_knife", "Knife" },
		{ "tf_weapon_sentry_revenge", "Frontier Justice" },
		{ "tf_weapon_shotgun_building_rescue", "Rescue Ranger" },
		{ "tf_weapon_shotgun", "Shotgun" },
		{ "tf_weapon_smg", "SMG" },
		{ "tf_weapon_charged_smg", "Cleaner's Carbine" },
		{ "tf_weapon_pistol", "Pistol" },
		{ "tf_weapon_cleaver", "Flying Guillotine" },
		{ "tf_weapon_bat", "Bat" },
		{ "tf_weapon_sword", "Sword" },
		{ "tf_weapon_katana", "Half-Zatoichi" },
		{ "tf_weapon_stickbomb", "Ullapool Caber" },
		{ "tf_weapon_fists", "Fists" },
		{ "tf_weapon_wrench", "Wrench" },
		{ "tf_weapon_robot_arm", "Gunslinger" },
		{ "tf_weapon_laser_pointer", "Wrangler" },
		{ "tf_weapon_mechanical_arm", "Short Circuit" },
		{ "tf_weapon_bonesaw", "Bonesaw" },
		{ "tf_weapon_fireaxe", "Fire Axe" },
		{ "tf_weapon_breakable_sign", "Neon Annihilator" },
		{ "tf_weapon_slap", "Hot Hand" },
		{ "tf_weapon_rocketpack", "Thermal Thruster" },
		{ "tf_weapon_shovel", "Shovel" },
		{ "tf_weapon_buff_item", "Banner" },
		{ "tf_weapon_bottle", "Bottle" },
		{ "tf_weapon_club", "Kukri" },
		{ "tf_weapon_jar_milk", "Mad Milk" },
		{ "tf_weapon_jar_gas", "Gas Passer" },
		{ "tf_weapon_jar", "Jar" },
		{ "tf_weapon_lunchbox_drink", "Energy Drink" },
		{ "tf_weapon_lunchbox", "Snack" },
		{ "tf_weapon_raygun", "Righteous Bison" },
		{ "tf_weapon_drg_pomson", "Pomson" }
	};
	for (int i = 0; i < sizeof(kinds); i++)
	{
		if (StrContains(classname, kinds[i][0]) == 0)
		{
			strcopy(name, maxlen, kinds[i][1]);
			return;
		}
	}
	strcopy(name, maxlen, "Weapon");
}

/** A robot's name as plain text: whole characters, no colour codes. */
stock void TitanFound_CleanName(char[] name)
{
	Titan_Utf8Clean(name);
	for (int i = 0; name[i] != '\0'; i++)
	{
		if (name[i] > 0 && name[i] < ' ')
		{
			name[i] = ' '; // a colour code
		}
	}
	TrimString(name);
}

/** The mission of a popfile path ("scripts/population/mvm_decoy_advanced.pop" is "mvm_decoy_advanced"), "" when none. */
stock void TitanFound_MissionOf(const char[] path, char[] mission, int maxlen)
{
	strcopy(mission, maxlen, path[FindCharInString(path, '/', true) + 1]);
	int end = strlen(mission) - 4;
	if (end >= 0 && StrEqual(mission[end], ".pop", false))
	{
		mission[end] = '\0';
	}
	TitanFound_CleanName(mission);
}

/** "Giant Heavy's Minigun": who dropped it (whole characters, at most TITAN_FOUND_OWNER bytes) and the weapon. */
stock void TitanFound_Title(const char[] who, const char[] kind, char[] title, int maxlen)
{
	char owner[TITAN_FOUND_OWNER + 1];
	strcopy(owner, sizeof(owner), who);
	TitanFound_CleanName(owner);
	if (owner[0] == '\0')
	{
		strcopy(owner, sizeof(owner), "Robot");
	}
	int len = strlen(owner);
	Format(title, maxlen, "%s'%s %s", owner, owner[len - 1] == 's' ? "" : "s", kind);
}
