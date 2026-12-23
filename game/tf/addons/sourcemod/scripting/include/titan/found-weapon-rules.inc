// Weapons found in the fight (titantf/titan#1348): the pure rules
// titan-robotweapons and titan-legends share. When a weapon on the ground is in
// reach of the pickup key, which boots, shields and backpacks take up a weapon's
// place, which of its attributes are stats, and what a found weapon is called. No game state here; tests in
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
/** Most item attributes a found weapon carries (its stats and its killstreak look; the event takes 32). */
#define TITAN_FOUND_ATTRS_MAX  22
/** The event takes values up to this, up and down. */
#define TITAN_FOUND_VALUE_MAX  1000000.0
/** Most of a title that is the name of who dropped the weapon (bytes). */
#define TITAN_FOUND_OWNER      60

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

/** The killstreak sheen and tier: the look a found weapon gets of its own (TitanFound_AddLook). */
stock bool TitanFound_IsLook(int attr)
{
	return attr == 2014 || attr == 2025;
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

/** "Giant Heavy's Minigun": who dropped it (whole characters, at most TITAN_FOUND_OWNER bytes) and the weapon. */
stock void TitanFound_Title(const char[] who, const char[] kind, char[] title, int maxlen)
{
	char owner[TITAN_FOUND_OWNER + 1];
	strcopy(owner, sizeof(owner), who);
	Titan_Utf8Clean(owner);
	for (int i = 0; owner[i] != '\0'; i++)
	{
		if (owner[i] > 0 && owner[i] < ' ')
		{
			owner[i] = ' '; // a colour code
		}
	}
	TrimString(owner);
	if (owner[0] == '\0')
	{
		strcopy(owner, sizeof(owner), "Robot");
	}
	int len = strlen(owner);
	Format(title, maxlen, "%s'%s %s", owner, owner[len - 1] == 's' ? "" : "s", kind);
}
