// x10 stats for a weapon that a plugin made (titantf/titan#7056): one of a TF2
// loadout from titan.tf in Freak Fortress. tf2x10 itself does the weapons that
// TF2 gives a player, when they spawn or resupply.
//
// tf2x10 is only on some maps, so ask through TitanX10_Stats.
#if defined _titan_x10_included
 #endinput
#endif
#define _titan_x10_included

/**
 * Gives a weapon the stats of its item from the weapon list of this map, the
 * same that the player's own weapon of that kind has. Call it once the weapon
 * has its own stats and is in the player's hands (or worn), before its ammo is
 * filled. Only the weapon in the hands changes, never what the player owns.
 *
 * @return True when the weapon got the stats. False when x10 is off on this
 *         map, for a boss and the boss's team, and for an item without stats in the list.
 */
native bool TitanX10_StatsWeapon(int client, int weapon);

/** TitanX10_StatsWeapon, false without tf2x10. */
stock bool TitanX10_Stats(int client, int weapon)
{
	return GetFeatureStatus(FeatureType_Native, "TitanX10_StatsWeapon") == FeatureStatus_Available
		&& TitanX10_StatsWeapon(client, weapon);
}

public SharedPlugin __pl_titan_x10 =
{
	name = "tf2x10",
	file = "tf2x10.smx",
	required = 0,
};

public void __pl_titan_x10_SetNTVOptional()
{
	MarkNativeAsOptional("TitanX10_StatsWeapon");
}
