// titan-robotweapons: putting a custom weapon in a player's hands: the robot
// weapon they took (hold.sp) and the ones from their Titan loadout
// (loadout.sp, #1349). Both are a stock weapon entity with the exact stats, in
// place of the player's own weapon of that slot, with the MvM upgrades bought
// for the slot (titan/mvm-upgrades, #1647). Which of them is out decides the size of
// the hands and the giant sounds (titan/giant-hands, #1422; titan/giant-sounds, #1520),
// and a Mythic or Exotic one gives its robot's powers meanwhile (titan/weapon-powers, #1657).

#include <titan/giant-hands>
#include <titan/giant-sounds>
#include <titan/weapon-powers>

/** RobotWeapons_Which: from here on the robot weapon they took, + its slot. 0 to 2 are the loadout weapon of that slot. */
#define ROBOTWEAPON_HELD 3
/** The custom weapons of a player: one they took and one of their loadout per slot. */
#define ROBOTWEAPON_WHICH (ROBOTWEAPON_HELD + TITAN_FOUND_SLOTS)

/* The giant weapon the hands and sounds are set for (reference). */
static int s_iCarried[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };

/* The kept weapon of each slot whose powers are in the server log already (RobotWeaponItem.copy). */
static int s_iPowersLogged[MAXPLAYERS + 1][ROBOTLOADOUT_SLOTS];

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
	Pvp_SetStats(weapon, item);
	Loadout_OnSlotTaken(client, item.slot);
	TitanFound_ClearSlot(client, item.slot);
	EquipPlayerWeapon(client, weapon);
	// TF2 may have put upgrades bought for this item number on it already (a resupply, #1647). Back to its own
	// stats, so TitanMvm_Carry puts each on once: twice went over TF2's limit, and that part was paid back.
	TF2Attrib_RemoveAll(weapon);
	Pvp_SetStats(weapon, item);
	TitanX1000_Boost(client, weapon);   // #1601
	TitanMvm_Carry(client, weapon);     // #1647, after the x1000 stats: an upgrade goes on top of them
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

/** Which custom weapon of the player this entity is: ROBOTWEAPON_HELD + slot, a loadout slot (0 to 2) or -1 for none. */
int RobotWeapons_Which(int client, int weapon)
{
	if (weapon <= MaxClients || !RobotWeapons_IsHuman(client))
	{
		return -1;
	}
	for (int slot = 0; slot < TITAN_FOUND_SLOTS; slot++)
	{
		if (Hold_Weapon(client, slot) == weapon)
		{
			return ROBOTWEAPON_HELD + slot;
		}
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
	int weapon = which >= ROBOTWEAPON_HELD ? Hold_Weapon(client, which - ROBOTWEAPON_HELD) : Loadout_Weapon(client, which);
	if (weapon <= MaxClients)
	{
		return -1;
	}
	if (which >= ROBOTWEAPON_HELD)
	{
		item = g_Held[TitanFound_At(client, which - ROBOTWEAPON_HELD)];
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

/* --------------------- giant weapons and robot powers --------------------- */

/**
 * The first time a Mythic or Exotic weapon from the player's inventory is in
 * their hands (#2929): the server log gets what it gives, once per weapon.
 */
static bool Carry_IsNew(int client, const RobotWeaponItem item)
{
	if (item.copy == 0 || item.tier == TitanWeaponTier_Base || item.slot < 0 || item.slot >= ROBOTLOADOUT_SLOTS
		|| s_iPowersLogged[client][item.slot] == item.copy)
	{
		return false;
	}
	s_iPowersLogged[client][item.slot] = item.copy;
	return true;
}

/**
 * The custom weapon in the player's hands is a giant's: the hands grow and the
 * giant sounds play. A Mythic or Exotic one: its robot's powers are on.
 * `picked`: just taken, so the server log gets its lines.
 */
void Carry_Update(int client, bool picked)
{
	int which = RobotWeapons_Out(client);
	RobotWeaponItem item;
	int weapon = which == -1 ? -1 : RobotWeapons_Get(client, which, item);
	bool log = picked || (weapon != -1 && Carry_IsNew(client, item));
	TitanPowers_Carry(client, weapon, item.tier, item.robot, item.title, log);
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
	TitanPowers_Forget(client);
	s_iCarried[client] = INVALID_ENT_REFERENCE;
}

/** The frame after a switch: not while TF2 still changes the weapon. The screen shows a custom weapon's name (wear.sp, #1661). */
public void Carry_Frame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (RobotWeapons_IsHuman(client))
	{
		Carry_Update(client, false);
		Wear_ShowName(client);
	}
}
