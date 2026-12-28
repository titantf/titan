// titan-consumables: the items that respawn a player, and the mode where a respawn
// changes their side (#3734) or ends their role (#3850, #3901). No game natives here:
// tests/test-titan-consumables-respawn.sp tests it.

/** Every item that ends in TF2_RespawnPlayer: reanimate.sp, player.sp, classswap.sp and nextdeath.sp. */
bool Respawn_Is(const char[] fn)
{
	return StrEqual(fn, "Item_Reanimate") || StrEqual(fn, "Item_SpaceWarp") || StrEqual(fn, "Item_ChangeClass")
		|| StrEqual(fn, "Item_RiseFromTheDead");
}

/** Super Zombie Fortress sends every survivor who spawns in a running round to the zombies. */
bool Respawn_ChangesSide(const char[] serverType, const char[] fn)
{
	return StrContains(serverType, "Super Zombie Fortress") != -1 && Respawn_Is(fn);
}

/**
 * Mobster VIP (#3850): the script of the map takes the role from a VIP who gets a new loadout. `model` is the
 * custom model of the player: only the VIP has the Mobster. The other two items work on the dead alone.
 */
bool Respawn_EndsVip(const char[] model, const char[] fn)
{
	return StrContains(model, "models/vip_mobster/", false) == 0
		&& Respawn_OfTheLiving(fn);
}

/**
 * Stop That Tank (#3901): the mode ends the giant robot of whoever spawns while they are one. `miniBoss` is
 * their m_bIsMiniBoss.
 */
bool Respawn_EndsGiant(const char[] serverType, bool miniBoss, const char[] fn)
{
	return miniBoss && StrContains(serverType, "Stop That Tank") != -1 && Respawn_OfTheLiving(fn);
}

/** The two items that respawn a player who is alive. */
static bool Respawn_OfTheLiving(const char[] fn)
{
	return StrEqual(fn, "Item_SpaceWarp") || StrEqual(fn, "Item_ChangeClass");
}
