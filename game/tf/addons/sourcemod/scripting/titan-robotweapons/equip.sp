// titan-robotweapons: putting a custom weapon in a player's hands: the robot
// weapon they took (hold.sp) and the ones from their Titan loadout
// (loadout.sp, #1349). Both are a stock weapon entity with the exact stats, in
// place of the player's own weapon of that slot, with the MvM upgrades bought
// for it on this mission (upgrades.sp). Which of them is out decides the size of
// the hands and the giant sounds (titan/giant-hands, #1422; titan/giant-sounds, #1520).

#include <titan/giant-hands>
#include <titan/giant-sounds>

/** RobotWeapons_Which: the robot weapon they took. 0 to 2 are the loadout weapon of that slot. */
#define ROBOTWEAPON_HELD 3
/** How many custom weapons a player can have at once: the one they took and one per loadout slot. */
#define ROBOTWEAPON_WHICH 4

/* The giant weapon the hands and sounds are set for (reference). */
static int s_iCarried[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };

/** The weapon with its stats in the player's slot, with full ammo; -1 if it could not be made. */
int RobotWeapons_Equip(int client, const RobotWeaponItem item)
{
	if (!g_bAttrib || !Titan_CanSpawnEntity() || !IsPlayerAlive(client))
	{
		return -1;
	}
	int weapon = CreateEntityByName(item.classname);
	if (weapon <= MaxClients || !IsValidEntity(weapon))
	{
		return -1;
	}
	char netClass[64];
	GetEntityNetClass(weapon, netClass, sizeof(netClass));
	SetEntData(weapon, FindSendPropInfo(netClass, "m_iItemDefinitionIndex"), item.defindex);
	SetEntData(weapon, FindSendPropInfo(netClass, "m_bInitialized"), 1);
	SetEntData(weapon, FindSendPropInfo(netClass, "m_iEntityLevel"), 100);
	SetEntData(weapon, FindSendPropInfo(netClass, "m_iEntityQuality"), 6);
	SetEntProp(weapon, Prop_Send, "m_bValidatedAttachedEntity", 1);
	DispatchSpawn(weapon);
	for (int i = 0; i < item.attrCount; i++)
	{
		TF2Attrib_SetByDefIndex(weapon, item.attrs[i], item.values[i]);
	}
	Loadout_OnSlotTaken(client, item.slot);
	TitanFound_ClearSlot(client, item.slot);
	EquipPlayerWeapon(client, weapon);
	TitanX1000_Boost(client, weapon);   // #1601
	Upgrades_Apply(client, weapon, item.copy); // after the x1000 stats: an upgrade counts them in
	if (HasEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType"))
	{
		int type = GetEntProp(weapon, Prop_Send, "m_iPrimaryAmmoType");
		if (type >= 0)
		{
			GivePlayerAmmo(client, 999, type, true);
		}
	}
	return weapon;
}

/** Which custom weapon of the player this entity is: ROBOTWEAPON_HELD, a loadout slot (0 to 2) or -1 for none. */
int RobotWeapons_Which(int client, int weapon)
{
	if (weapon <= MaxClients || !RobotWeapons_IsHuman(client))
	{
		return -1;
	}
	if (Hold_Has(client) && EntRefToEntIndex(g_iHeldWeapon[client]) == weapon)
	{
		return ROBOTWEAPON_HELD;
	}
	return Loadout_SlotOf(client, weapon);
}

/** The custom weapon in the player's hands now (RobotWeapons_Which), -1 for their own. */
int RobotWeapons_Out(int client)
{
	return RobotWeapons_IsHuman(client) && IsPlayerAlive(client)
		? RobotWeapons_Which(client, GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon")) : -1;
}

/** The player's custom weapon `which`: its entity (-1 when they have none there) and what it is. */
int RobotWeapons_Get(int client, int which, RobotWeaponItem item)
{
	int weapon = which == ROBOTWEAPON_HELD
		? (Hold_Has(client) ? EntRefToEntIndex(g_iHeldWeapon[client]) : -1) : Loadout_Weapon(client, which);
	if (weapon <= MaxClients)
	{
		return -1;
	}
	if (which == ROBOTWEAPON_HELD)
	{
		item = g_Held[client];
	}
	else
	{
		item = g_Given[client * ROBOTLOADOUT_SLOTS + which];
	}
	return weapon;
}

/** Plugin end: every player gets their own weapons back. */
void RobotWeapons_LoseAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!RobotWeapons_IsHuman(client))
		{
			continue;
		}
		RobotWeaponItem item;
		int refs[ROBOTWEAPON_WHICH];
		for (int which = 0; which < ROBOTWEAPON_WHICH; which++)
		{
			int weapon = RobotWeapons_Get(client, which, item);
			refs[which] = weapon == -1 ? INVALID_ENT_REFERENCE : EntIndexToEntRef(weapon);
		}
		// Nobody has one any more, so nothing gives them again.
		Hold_Forget(client);
		Loadout_Forget(client);
		for (int which = 0; which < ROBOTWEAPON_WHICH; which++)
		{
			Hold_Restore(client, EntRefToEntIndex(refs[which]), true);
		}
	}
}

/* ------------------------------ giant weapons ----------------------------- */

/**
 * The custom weapon in the player's hands is a giant's: the hands grow and the
 * giant sounds play. `picked`: just taken, so the server log gets its lines.
 */
void Carry_Update(int client, bool picked)
{
	int which = RobotWeapons_Out(client);
	RobotWeaponItem item;
	int weapon = which == -1 ? -1 : RobotWeapons_Get(client, which, item);
	if (weapon == -1 || item.scale <= 1.0 || (!picked && EntRefToEntIndex(s_iCarried[client]) == weapon))
	{
		return;
	}
	s_iCarried[client] = EntIndexToEntRef(weapon);
	TitanHands_Carry(client, weapon, item.scale, picked);
	TitanGiantSounds_Carry(client, weapon, item.defindex, item.scale, picked);
}

/** The player's weapons go or change (lost, resupply, map end, disconnect). */
void Carry_Forget(int client)
{
	TitanHands_Forget(client);
	TitanGiantSounds_Forget(client);
	s_iCarried[client] = INVALID_ENT_REFERENCE;
}

/** The frame after a switch: not while TF2 still changes the weapon. */
public void Carry_Frame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (RobotWeapons_IsHuman(client))
	{
		Carry_Update(client, false);
	}
}
