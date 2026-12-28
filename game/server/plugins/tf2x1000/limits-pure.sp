// tf2x1000 and tf2x10: numbers that TF2 itself cannot hold or send
// (titantf/titan#3433, #3434, #3435). No engine calls, so tests/test-tf2x1000-limits.sp covers it.

/**
 * Most crits a player has in TF2's own count (m_iRevengeCrits). TF2 cuts that count to 35 at each shot, so the rest
 * waits in the plugin. One under 35: a teammate the Manmelter extinguishes still makes the count go up.
 */
#define LIMITS_CRITS_SHOWN    34
/** Most damage and health in player_hurt and npc_hurt: the events have 16 bits with a sign for them. */
#define LIMITS_EVENT_MOST     32767

/** The part of a player's crits that goes in TF2's count. */
stock int Limits_CritsShown(int total)
{
	if (total < 0)
	{
		return 0;
	}
	return total > LIMITS_CRITS_SHOWN ? LIMITS_CRITS_SHOWN : total;
}

/** A number as an event can carry it. */
stock int Limits_EventNumber(int number)
{
	return number > LIMITS_EVENT_MOST ? LIMITS_EVENT_MOST : number;
}

/**
 * The clip of a weapon whose clip stats changed. TF2 filled it for `was`, the product of the stats at that time, and
 * they are `now` since. The size without stats is a whole number, so it is rounded first: 2 of a Force-A-Nature (x0.34)
 * are 6.
 */
stock int Limits_Clip(int clip, float was, float now)
{
	if (clip <= 0 || was <= 0.0 || now <= 0.0 || was == now)
	{
		return clip; // none, one that is loaded while firing, or already right
	}
	int normal = RoundToNearest(float(clip) / was);
	int fitted = RoundToNearest(float(normal < 1 ? 1 : normal) * now);
	return fitted < 1 ? 1 : fitted;
}

/**
 * The ammo stat of a shotgun for the class that holds it: an Engineer's uses primary ammo, that of the others secondary
 * ammo, and the lists have one of the two for each item (#4028). True when `name` was the wrong one: `listed` has it then.
 */
stock bool Limits_ShotgunAmmo(const char[] classname, bool engineer, char name[64], char[] listed, int maxlen)
{
	if (StrContains(classname, "tf_weapon_shotgun") != 0
		|| !StrEqual(name, engineer ? "maxammo secondary increased" : "maxammo primary increased"))
	{
		return false;
	}
	strcopy(listed, maxlen, name);
	strcopy(name, sizeof(name), engineer ? "maxammo primary increased" : "maxammo secondary increased");
	return true;
}
