// TF2 loadouts from titan.tf (titantf/titan#1726): titan-tf2loadout puts the
// weapons and hats of a player's loadout on them. The taunt and the killstreak
// looks are titan-cosmetics' work, so it asks here.
#if defined _titan_tf2loadout_included
 #endinput
#endif
#define _titan_tf2loadout_included

#include <sdktools>

/** The weapon came from the player's TF2 loadout with a killstreak of its own: `!sheen` leaves it alone. */
native bool TitanTf2Loadout_HasKillstreak(int client, int weapon);

/** Taunt slots of a TF2 loadout, for each class (#2014). */
#define TITAN_TAUNT_SLOTS 8

/**
 * The taunt in a slot of the player's TF2 loadout for the class they play.
 * False when the slot is empty, or when loadouts are off here.
 *
 * @param slot       1 to TITAN_TAUNT_SLOTS.
 * @param defindex   The taunt's item number; the Kazotsky Kick's for a taunt of our own.
 * @param effect     Particle system of its unusual effect in the player's team colour, "" for none.
 * @param titan      Slug of a taunt of our own (custom_taunts_rows.sp of titan-cosmetics), "" for one of TF2.
 */
native bool TitanTf2Loadout_GetTauntSlot(int client, int slot, int &defindex, char[] effect, int effectLen, char[] titan, int titanLen);

/**
 * The weapon slots (1 = primary, 2 = secondary, 4 = melee) the player's TF2
 * loadout has a weapon for, for the class they play; 0 when it gives none here.
 * A slot in which they want their own weapon (titan/own-weapon) counts too.
 */
native int TitanTf2Loadout_WeaponSlots(int client);

/** The random loadout event runs (#212): everybody of a class has the same random weapons, so give none of your own. */
native bool TitanTf2Loadout_IsRandom();

/**
 * The player killed somebody with the weapon of this item number. True when it is a Strange one of their TF2 loadout
 * (#1886): its counter went up by one in the game. Whoever asks sends the kill to the site, which keeps the count.
 */
native bool TitanTf2Loadout_StrangeKill(int client, int defindex);

/**
 * Gives a living player or bot this custom weapon (#886) of their class now, in place of what is in its slot. It lasts
 * until their next resupply. `id` is the name of its file without .txt, like "pit-stop". Returns the weapon, or -1: no
 * such weapon for their class, or titan_custom_weapons is 0.
 */
native int TitanTf2Loadout_GiveCustom(int client, const char[] id);

/** The player just got weapons or hats of their TF2 loadout or the random event (about 0.2 s after a spawn or resupply). */
forward void TitanTf2Loadout_OnGiven(int client);

/** TitanTf2Loadout_HasKillstreak, false without titan-tf2loadout. */
stock bool TitanTf2Loadout_KeepsKillstreak(int client, int weapon)
{
	return GetFeatureStatus(FeatureType_Native, "TitanTf2Loadout_HasKillstreak") == FeatureStatus_Available
		&& TitanTf2Loadout_HasKillstreak(client, weapon);
}

/** TitanTf2Loadout_WeaponSlots, 0 without titan-tf2loadout. */
stock int TitanTf2Loadout_FindSlots(int client)
{
	return GetFeatureStatus(FeatureType_Native, "TitanTf2Loadout_WeaponSlots") == FeatureStatus_Available
		? TitanTf2Loadout_WeaponSlots(client) : 0;
}

/** TitanTf2Loadout_IsRandom, false without titan-tf2loadout. */
stock bool TitanTf2Loadout_RandomRuns()
{
	return GetFeatureStatus(FeatureType_Native, "TitanTf2Loadout_IsRandom") == FeatureStatus_Available
		&& TitanTf2Loadout_IsRandom();
}

/** TitanTf2Loadout_StrangeKill, false without titan-tf2loadout. */
stock bool TitanTf2Loadout_CountKill(int client, int defindex)
{
	return GetFeatureStatus(FeatureType_Native, "TitanTf2Loadout_StrangeKill") == FeatureStatus_Available
		&& TitanTf2Loadout_StrangeKill(client, defindex);
}

/**
 * The item number of the weapon a player_death counts for (#1911). TF2 names the weapon in the killer's hands for a kill
 * of their sentry: that one counts for the Wrangler while they aim it, else for their wrench, as on a Strange one in TF2.
 */
stock int TitanTf2Loadout_KillWeapon(Event event, int killer)
{
	int weapon = -1;
	if (killer > 0 && TitanTf2Loadout_IsSentryOf(event.GetInt("inflictor_entindex"), killer))
	{
		char classname[32];
		weapon = GetEntPropEnt(killer, Prop_Send, "m_hActiveWeapon");
		if (weapon != -1)
		{
			GetEntityClassname(weapon, classname, sizeof(classname));
		}
		if (!StrEqual(classname, "tf_weapon_laser_pointer"))
		{
			weapon = GetPlayerWeaponSlot(killer, 2);
		}
	}
	return weapon == -1 ? event.GetInt("weapon_def_index") : GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
}

/** `inflictor` is a sentry of this player, or a rocket of one. */
stock bool TitanTf2Loadout_IsSentryOf(int inflictor, int builder)
{
	if (inflictor <= MaxClients || !IsValidEntity(inflictor))
	{
		return false;
	}
	char classname[32];
	GetEntityClassname(inflictor, classname, sizeof(classname));
	if (StrEqual(classname, "tf_projectile_sentryrocket"))
	{
		inflictor = GetEntPropEnt(inflictor, Prop_Send, "m_hOwnerEntity");
		if (inflictor <= MaxClients)
		{
			return false;
		}
		GetEntityClassname(inflictor, classname, sizeof(classname));
	}
	return StrEqual(classname, "obj_sentrygun") && GetEntPropEnt(inflictor, Prop_Send, "m_hBuilder") == builder;
}

/** TitanTf2Loadout_GetTauntSlot, false without titan-tf2loadout. */
stock bool TitanTf2Loadout_FindTaunt(int client, int slot, int &defindex, char[] effect, int effectLen, char[] titan, int titanLen)
{
	return GetFeatureStatus(FeatureType_Native, "TitanTf2Loadout_GetTauntSlot") == FeatureStatus_Available
		&& TitanTf2Loadout_GetTauntSlot(client, slot, defindex, effect, effectLen, titan, titanLen);
}

public SharedPlugin __pl_titan_tf2loadout =
{
	name = "titan-tf2loadout",
	file = "titan-tf2loadout.smx",
	required = 0,
};

public void __pl_titan_tf2loadout_SetNTVOptional()
{
	MarkNativeAsOptional("TitanTf2Loadout_HasKillstreak");
	MarkNativeAsOptional("TitanTf2Loadout_GetTauntSlot");
	MarkNativeAsOptional("TitanTf2Loadout_WeaponSlots");
	MarkNativeAsOptional("TitanTf2Loadout_IsRandom");
	MarkNativeAsOptional("TitanTf2Loadout_StrangeKill");
	MarkNativeAsOptional("TitanTf2Loadout_GiveCustom");
}
