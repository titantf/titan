// titan-legends: pure helpers of the signature weapon a legend drops when it
// dies (#863): which weapons qualify, the stats of one no legend held (a
// test), who may pick it up and the class word of the chat line. No game
// state here; tests in tests/test-titan-legends-weapon.sp.

#include <titan/found-weapon-rules>
#include <titan/weapon-rarity>

/** A drop nobody takes vanishes after this many seconds. */
#define LEGEND_WEAPON_LIFETIME     60.0

/** One signature weapon: on the ground or in a player's hands. */
enum struct LegendWeaponItem
{
	/** 0 = no weapon here. */
	int defindex;
	int classType;
	int power;
	/** Size it had on the legend (1.0 normal, #1422). */
	float scale;
	/** Its name ("Legend V · Leeroy's Huntsman"), and its model on the ground. */
	char title[96];
	char model[PLATFORM_MAX_PATH];
	/** Its stats as it dropped, and its killstreak look. */
	int attrCount;
	int attrs[TITAN_FOUND_ATTRS_MAX];
	float values[TITAN_FOUND_ATTRS_MAX];
	/** Steam account whose titan inventory has it (0 = nobody's yet, TITAN_FOUND_NEVER_KEPT = never saved, #1348). */
	int keptBy;
	/** Number of the question whether the site keeps it (weapon-pickup.sp), and its id there, "" until the site answered. */
	int asked;
	char id[32];
	/** Rolled when it dropped (#1656), and the legend robot that had it. */
	TitanWeaponTier tier;
	TitanWeaponRarity rarity;
	TitanWeaponRobot robot;
	/** A player had it: it comes with the rounds left in its clip (-1 = no clip), not with new ammo. */
	bool used;
	int clip;
}

/** The weapon as it is made for its class: its entity and slot. */
enum struct LegendWeaponSpec
{
	char classname[64];
	int slot;
}

/**
 * The weapon goes from one place (the ground, a player's hands) to another as
 * it is. `from` is empty after, so there is only ever one of it. False when
 * there is none, or `to` already has one.
 */
bool LegendWeapon_Move(LegendWeaponItem from, LegendWeaponItem to)
{
	if (from.defindex <= 0 || to.defindex > 0)
	{
		return false;
	}
	to = from;
	from.defindex = 0;
	return true;
}

/** It is on its way into an inventory: the site has not answered yet, so nobody can let go of it (#7016). */
bool LegendWeapon_IsPending(const LegendWeaponItem item)
{
	return item.keptBy != 0 && item.keptBy != TITAN_FOUND_NEVER_KEPT && item.id[0] == '\0';
}

/** The site's answer: its id in the inventory, or "" when it was not saved. Then it is nobody's: who has it fights with it. */
void LegendWeapon_Answered(LegendWeaponItem item, const char[] id)
{
	strcopy(item.id, sizeof(LegendWeaponItem::id), id);
	if (id[0] == '\0')
	{
		item.keptBy = TITAN_FOUND_NEVER_KEPT;
	}
}

/**
 * A weapon a player holds and uses: a tf_weapon_* entity (or the all-class
 * saxxy), not a wearable (shields, boots, backpacks), builder, sapper, PDA or
 * invisibility watch. `classname` is already translated for the class.
 */
bool LegendWeapon_IsHoldable(const char[] classname)
{
	if (StrEqual(classname, "saxxy"))
	{
		return true;
	}
	if (StrContains(classname, "tf_weapon_") != 0)
	{
		return false;
	}
	if (StrEqual(classname, "tf_weapon_builder") || StrEqual(classname, "tf_weapon_sapper")
		|| StrEqual(classname, "tf_weapon_invis") || StrContains(classname, "tf_weapon_pda") == 0)
	{
		return false;
	}
	return true;
}

/**
 * The stats (attribute, value) of a signature weapon that no legend held: an
 * admin's test, or one the legend had not in its hands. A dropped one has the
 * stats it had on the legend instead (#1348). Every weapon: +50% damage, 20%
 * faster fire, +50% clip, 30% faster reload. `doubleFire`: the legend
 * fired twice as fast (the arrowVolley power, powers.sp), so its weapon does
 * too. A medigun also heals and builds charge 50% faster.
 * Returns how many were written (at most `maxlen`).
 */
int LegendWeapon_Stats(bool doubleFire, bool medigun, int[] attrs, float[] values, int maxlen)
{
	int count = 0;
	count = LegendWeapon_Put(attrs, values, maxlen, count, 2, 1.5);    // damage bonus
	count = LegendWeapon_Put(attrs, values, maxlen, count, 6, doubleFire ? 0.5 : 0.8); // fire rate bonus
	count = LegendWeapon_Put(attrs, values, maxlen, count, 4, 1.5);    // clip size bonus
	count = LegendWeapon_Put(attrs, values, maxlen, count, 97, 0.7);   // reload time decreased
	if (medigun)
	{
		count = LegendWeapon_Put(attrs, values, maxlen, count, 8, 1.5);  // heal rate bonus
		count = LegendWeapon_Put(attrs, values, maxlen, count, 10, 1.5); // ubercharge rate bonus
	}
	return count;
}

static int LegendWeapon_Put(int[] attrs, float[] values, int maxlen, int count, int attr, float value)
{
	if (count >= maxlen)
	{
		return count;
	}
	attrs[count] = attr;
	values[count] = value;
	return count + 1;
}

/**
 * Whether a player may take the weapon when it is in reach: alive, a human, of
 * the weapon's class (either team). One they already have goes to the ground.
 */
bool LegendWeapon_CanPick(int playerClass, int weaponClass, bool alive, bool bot)
{
	return alive && !bot && weaponClass >= 1 && weaponClass <= 9 && playerClass == weaponClass;
}

/** The class in a word for chat ("Soldier"), "" for none. TFClassType order. */
void LegendWeapon_ClassName(int classType, char[] name, int maxlen)
{
	static const char names[10][] = {
		"", "Scout", "Sniper", "Soldier", "Demoman", "Medic", "Heavy", "Pyro", "Spy", "Engineer"
	};
	strcopy(name, maxlen, classType >= 1 && classType <= 9 ? names[classType] : "");
}
