// titan-autoplay: what class.sp has to know about a weapon in a slot: has it
// rounds, does it fight at all, and how fast its shot flies.

#define ITEM_BEGGARS 730       // Beggar's Bazooka: loads while fire is held, shoots when it is let go
#define BEGGARS_LOAD 2         // rockets it loads before it lets go; one more than fits blows up in hand

/** Rounds left for a weapon: the clip plus what is carried. Melee and beams have plenty. */
int Class_Rounds(int client, int weapon)
{
	int clip = GetEntProp(weapon, Prop_Send, "m_iClip1");
	int type = GetEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType");
	if (type < 0)
	{
		return 100;
	}
	return (clip > 0 ? clip : 0) + GetEntProp(client, Prop_Send, "m_iAmmo", _, type);
}

/** Things in a weapon slot that do not fight: banners, parachutes, food, the Wrangler, the Thermal Thruster. */
static bool Class_Fights(int weapon)
{
	static const char no[][] = { "buff_item", "parachute", "lunchbox", "laser_pointer", "rocketpack" };
	char classname[64];
	GetEntityClassname(weapon, classname, sizeof(classname));
	for (int i = 0; i < sizeof(no); i++)
	{
		if (StrContains(classname, no[i]) != -1)
		{
			return false;
		}
	}
	return true;
}

/** The weapon in a slot when it can be used now, else -1. */
int Class_Usable(int client, int slot)
{
	int weapon = GetPlayerWeaponSlot(client, slot);
	return weapon > MaxClients && Class_Rounds(client, weapon) > 0 && Class_Fights(weapon) ? weapon : -1;
}

/**
 * Beggar's Bazooka: must the fire button be down to load it? Held with a full clip,
 * or with nothing left to load, the rocket goes off in the player's face.
 */
bool Class_LoadsBeggars(int client, int weapon)
{
	int clip = GetEntProp(weapon, Prop_Send, "m_iClip1");
	return clip < BEGGARS_LOAD && Class_Rounds(client, weapon) > (clip > 0 ? clip : 0);
}

/** An enemy building without a sapper on it. */
bool Class_CanSap(int entity)
{
	char classname[32];
	return GetEntityClassname(entity, classname, sizeof(classname)) && StrContains(classname, "obj_") == 0
		&& GetEntProp(entity, Prop_Send, "m_bHasSapper") == 0;
}

/** What a weapon choice needs besides the weapon: the builder (sapper) is only found by the object it builds. */
int Class_Subtype(int weapon)
{
	return weapon > MaxClients && HasEntProp(weapon, Prop_Send, "m_iObjectType") ? GetEntProp(weapon, Prop_Send, "m_iObjectType") : 0;
}

/** Speed of what the weapon shoots; 0 = hits at once. */
float Class_ShotSpeed(const char[] classname)
{
	if (StrContains(classname, "rocketlauncher") != -1 || StrContains(classname, "particle_cannon") != -1)
	{
		return 1100.0;
	}
	if (StrContains(classname, "grenadelauncher") != -1 || StrContains(classname, "cannon") != -1)
	{
		return 1200.0;
	}
	if (StrContains(classname, "flaregun") != -1 || StrContains(classname, "crossbow") != -1 || StrContains(classname, "compound_bow") != -1)
	{
		return 2200.0;
	}
	if (StrContains(classname, "syringegun") != -1 || StrContains(classname, "pipebomblauncher") != -1)
	{
		return 1000.0;
	}
	return 0.0;
}
