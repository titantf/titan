// x1000 stats for a weapon that a player gets in the middle of a life
// (titantf/titan#1601): one picked up from a robot, a giant or a Legend.
// tf2x1000 itself does a player's own weapons, when they spawn or resupply.
//
// tf2x1000 is not on every map (Machine Attacks and Idle unload it), so ask
// through TitanX1000_Boost.
#if defined _titan_x1000_included
 #endinput
#endif
#define _titan_x1000_included

/**
 * Gives a weapon the x1000 stats of its item on top of its own. No stat gets
 * worse, and the total damage stays within the limits at the top of
 * configs/x1000.mvm.txt. Call it once the weapon has its own stats and is in
 * the player's hands, before its ammo is filled. All stats are on it when this
 * returns, and tf2x1000 never touches that weapon again: upgrades bought for it
 * stay. Only the weapon in the hands changes, never what the player owns.
 *
 * @return True when the weapon got the stats. False when x1000 is off on this
 *         map, for a robot, for an item without x1000 stats and for a weapon
 *         that got them before.
 */
native bool TitanX1000_BoostWeapon(int client, int weapon);

/** TitanX1000_BoostWeapon, false without tf2x1000. */
stock bool TitanX1000_Boost(int client, int weapon)
{
	return GetFeatureStatus(FeatureType_Native, "TitanX1000_BoostWeapon") == FeatureStatus_Available
		&& TitanX1000_BoostWeapon(client, weapon);
}

public SharedPlugin __pl_titan_x1000 =
{
	name = "tf2x1000",
	file = "tf2x1000.smx",
	required = 0,
};

public void __pl_titan_x1000_SetNTVOptional()
{
	MarkNativeAsOptional("TitanX1000_BoostWeapon");
}
