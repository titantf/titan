// titan-mvm auto-upgrade: whose list the station has now, and which leftover buys do something
// (titantf/titan#1596). Used by autoupgrade-data.sp, autoupgrade-spend.sp and autoupgrade-rest.sp. Also what TF2 asks
// for an upgrade (autoupgrade-items.sp, upgrade-menu-list.sp).
// Pure rules, so tests/test-titan-mvm-autoupgrade.sp includes this file on its own. Needs <sourcemod>.
//
// Machine Attacks maps have a row of signs at the station. Shooting one switches the station to another
// list for everyone, and PREMIUM comes back 30 seconds later. The signs and their lists, read from all 21
// maps (the sign's picture next to each button, and the file that button sets):
//   sign       file                                            who buys from it
//   NORMAL     scripts/items/mvm_upgrades.txt (TF2's own)      every class
//   PREMIUM    mvm_pu_new.txt, mvm_pu.txt                      every class
//   SUPPORT    mvm_pu_po_new.txt, mvm_pu_po.txt                every class
//   PACKAGE    mvm_pu_pa_new.txt, mvm_pu_pa.txt                every class
//   a class    mvm_pu_<class>_new.txt, mvm_pu_<class>.txt      only that class
//   (none)     mvm_pu_melee.txt (in the pack, no map uses it)  every class
// Episodes 7 and 8 have the short names in scripts/ma_pu, the other maps carry the "_new" ones inside the
// map file in scripts/items. The contents differ a little from map to map, so the name decides.
// The other MvM maps can have our own extended lists (#1640): scripts/titan_upgrades/extended_<class>.txt.
// Any other file is an unknown list: only the class plan is bought from it.

#define AUTO_LIST_UNKNOWN -1
#define AUTO_LIST_SHARED 0   // else the TFClassType it is for

char g_AutoClassNames[][] = { "", "scout", "sniper", "soldier", "demoman", "medic", "heavy", "pyro", "spy", "engineer" };

/**
 * The weapon slot (GetPlayerWeaponSlot) of what the station sells for in a loadout slot. They are the same but for
 * the Spy: the revolver is loadout slot 1 and weapon slot 0, the sapper loadout slot 4 and weapon slot 1.
 */
int AutoLists_WeaponSlot(int class, int slot)
{
	if (StrEqual(g_AutoClassNames[class], "spy"))
	{
		switch (slot)
		{
			case 1: return 0;
			case 4: return 1;
		}
	}
	return slot;
}

/** The class a list is for, AUTO_LIST_SHARED or AUTO_LIST_UNKNOWN, by its file name. */
int AutoLists_Of(const char[] path)
{
	char name[64];
	int at = FindCharInString(path, '/', true);
	int back = FindCharInString(path, '\\', true);
	strcopy(name, sizeof(name), path[(at > back ? at : back) + 1]);
	int end = strlen(name) - 4;
	if (end < 1 || !StrEqual(name[end], ".txt", false))
	{
		return AUTO_LIST_UNKNOWN;
	}
	name[end] = '\0';
	if (StrEqual(name, "mvm_upgrades", false))
	{
		return AUTO_LIST_SHARED;
	}
	if (strncmp(name, "extended_", 9, false) == 0)
	{
		return AutoLists_Class(name[9]);
	}
	if (strncmp(name, "mvm_pu", 6, false) != 0)
	{
		return AUTO_LIST_UNKNOWN;
	}
	end -= 4;
	if (end >= 6 && StrEqual(name[end], "_new", false))
	{
		name[end] = '\0';
	}
	static const char shared[][] = { "mvm_pu", "mvm_pu_po", "mvm_pu_pa", "mvm_pu_melee" };
	for (int i = 0; i < sizeof(shared); i++)
	{
		if (StrEqual(name, shared[i], false))
		{
			return AUTO_LIST_SHARED;
		}
	}
	return name[6] == '_' ? AutoLists_Class(name[7]) : AUTO_LIST_UNKNOWN;
}

static int AutoLists_Class(const char[] name)
{
	for (int i = 1; i < sizeof(g_AutoClassNames); i++)
	{
		if (StrEqual(name, g_AutoClassNames[i], false))
		{
			return i;
		}
	}
	return AUTO_LIST_UNKNOWN;
}

/** True when the list is another class's: nothing is bought from it, and the cash stays. */
bool AutoLists_Holds(int list, int class)
{
	return list > AUTO_LIST_SHARED && list != class;
}

/** True when nothing else is bought until the upgrade is paid: the Medic's projectile shield (#1693). */
bool AutoLists_PaidFirst(const char[] attr)
{
	return AutoLists_Is(attr, "generate rage on heal");
}

/**
 * What TF2 asks: half the list's price for these upgrades on a class's lesser weapons, as its
 * GetCostForUpgrade does. The canteen discount of a Medic's Canteen Specialist is left out.
 */
int AutoLists_Price(const char[] attr, int cost, int slot, int class)
{
	static const char halved[][] =
	{
		"clip size bonus", "fire rate bonus", "maxammo secondary increased", "heal on kill",
		"projectile penetration", "clip size bonus upgrade", "projectile penetration heavy"
	};
	// The numbers are TFClassType's: 4 Demoman, 8 Spy, 9 Engineer.
	bool lesser = (slot == 0 && class == 9) || (slot == 1 && class != 4) || (slot == 2 && class != 8 && class != 9);
	for (int i = 0; lesser && i < sizeof(halved); i++)
	{
		if (AutoLists_Is(attr, halved[i]))
		{
			return cost / 2;
		}
	}
	return cost;
}

/**
 * True when TF2 would sell the upgrade for the weapon, but it does nothing there. TF2 checks the weapon
 * only for the upgrades of its own list; the ones Machine Attacks adds it takes on anything that does
 * damage, such as a bigger blast on a shotgun. `weapon` is the entity's class name, "" for a worn item;
 * `clip` is false for a weapon that never reloads. Upgrades not named here work on every weapon.
 */
bool AutoLists_Useless(const char[] attr, int slot, const char[] weapon, bool clip)
{
	if (slot < 0)
	{
		return false;
	}
	if (AutoLists_Is(attr, "reload time decreased while healed"))
	{
		return !clip;
	}
	if (AutoLists_Is(attr, "melee range multiplier"))
	{
		return slot != 2;
	}
	if (AutoLists_Is(attr, "bullets per shot bonus") || AutoLists_Is(attr, "weapon spread bonus"))
	{
		static const char guns[][] = { "scattergun", "shotgun", "soda_popper", "pep_brawler", "handgun", "pistol", "minigun", "smg", "revolver", "sniperrifle", "sentry_revenge" };
		// The Rescue Ranger is a shotgun by name only: it shoots one bolt.
		return !AutoLists_Any(weapon, guns, sizeof(guns)) || StrContains(weapon, "building_rescue", false) != -1;
	}
	if (AutoLists_Is(attr, "blast radius increased") || AutoLists_Is(attr, "rocketjump attackrate bonus"))
	{
		static const char blasts[][] = { "rocketlauncher", "particle_cannon", "grenadelauncher", "pipebomblauncher", "weapon_cannon" };
		// The Dragon's Fury is a rocket launcher by name only.
		return !AutoLists_Any(weapon, blasts, sizeof(blasts)) || StrContains(weapon, "fireball", false) != -1;
	}
	if (AutoLists_Is(attr, "max pipebombs increased") || AutoLists_Is(attr, "stickybomb charge rate") || AutoLists_Is(attr, "stickybomb_charge_damage_increase"))
	{
		return StrContains(weapon, "pipebomblauncher", false) == -1;
	}
	if (AutoLists_Is(attr, "headshot damage increase") || AutoLists_Is(attr, "sniper full charge damage bonus"))
	{
		return StrContains(weapon, "sniperrifle", false) == -1;
	}
	if (AutoLists_Is(attr, "minigun spinup time decreased"))
	{
		return StrContains(weapon, "minigun", false) == -1;
	}
	if (AutoLists_Is(attr, "airblast cost decreased") || AutoLists_Is(attr, "extinguish restores health"))
	{
		static const char airblasts[][] = { "flamethrower", "fireball" };
		return !AutoLists_Any(weapon, airblasts, sizeof(airblasts));
	}
	return false;
}

static bool AutoLists_Is(const char[] attr, const char[] name)
{
	return StrEqual(attr, name, false);
}

static bool AutoLists_Any(const char[] weapon, const char[][] parts, int count)
{
	for (int i = 0; i < count; i++)
	{
		if (StrContains(weapon, parts[i], false) != -1)
		{
			return true;
		}
	}
	return false;
}
