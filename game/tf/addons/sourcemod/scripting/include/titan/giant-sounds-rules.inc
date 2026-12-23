// Which weapons have a giant's sounds in TF2, and when a held one plays them
// (titantf/titan#1520). Pure: no game state; tests in
// tests/test-titan-giant-sounds.sp. The rest is titan/giant-sounds.inc.
//
// The list is TF2's own: every item of items_game.txt with sounds under
// "visuals_mvm_boss", what the game plays for a giant robot. Only the stock
// minigun and the stock rocket launcher have them, with their skins. A giant
// with any other weapon (Natascha, Black Box, a flamethrower, a grenade
// launcher, a scattergun...) sounds like everyone else in TF2 too.
#if defined _titan_giant_sounds_rules_included
 #endinput
#endif
#define _titan_giant_sounds_rules_included

/** TF2's TF_TEAM_PVE_INVADERS_GIANTS: no real team, the number of a giant's looks and sounds. */
#define TITAN_GIANT_SOUND_TEAM 4

enum TitanGiantSounds
{
	/** TF2 has no giant sounds for it. */
	TitanGiantSounds_None = 0,
	TitanGiantSounds_Minigun,
	TitanGiantSounds_Rocket
};

/** The stock Minigun and its skins. */
stock const int TITAN_GIANT_MINIGUNS[] = {
	15, 202, 298, 654, 793, 802, 850, 882, 891, 900, 909, 958,
	967, 1206, 15004, 15020, 15026, 15031, 15040, 15055, 15086, 15087, 15088, 15098,
	15099, 15123, 15124, 15125, 15147
};

/** The stock Rocket Launcher and its skins. */
stock const int TITAN_GIANT_ROCKETS[] = {
	18, 205, 658, 800, 809, 889, 898, 907, 916, 965, 974, 15006,
	15014, 15028, 15043, 15052, 15057, 15081, 15104, 15105, 15129, 15130, 15150
};

/** TF2's sounds of those weapons on a giant (scripts/game_sounds_mvm.txt). */
stock const char TITAN_GIANT_SOUND_LIST[][] = {
	"MVM.GiantHeavyGunWindUp",
	"MVM.GiantHeavyGunSpin",
	"MVM.GiantHeavyGunFire",
	"MVM.GiantHeavyGunWindDown",
	"MVM.GiantSoldierRocketShoot",
	"MVM.GiantSoldierRocketShootCrit"
};

/** The giant sounds TF2 has for a weapon, by item number. */
stock TitanGiantSounds Titan_GiantSoundsOf(int defindex)
{
	for (int i = 0; i < sizeof(TITAN_GIANT_MINIGUNS); i++)
	{
		if (TITAN_GIANT_MINIGUNS[i] == defindex)
		{
			return TitanGiantSounds_Minigun;
		}
	}
	for (int i = 0; i < sizeof(TITAN_GIANT_ROCKETS); i++)
	{
		if (TITAN_GIANT_ROCKETS[i] == defindex)
		{
			return TitanGiantSounds_Rocket;
		}
	}
	return TitanGiantSounds_None;
}

/** The giant sounds a picked up weapon plays: only one from a giant, a normal robot's keeps the normal sound. */
stock TitanGiantSounds Titan_GiantSoundsHeld(int defindex, float scale)
{
	return scale > 1.0 ? Titan_GiantSoundsOf(defindex) : TitanGiantSounds_None;
}

/**
 * The team number a weapon shows. `carried`: a giant's weapon in its new
 * owner's hands. `firing`: the server runs the owner's shot right now. A
 * minigun has its owner's team then, so its upgrade that shoots down enemy
 * projectiles leaves the team's own alone; TF2 plays its sounds on the
 * players' PCs, which only ever see the number after the shot. The rocket
 * launcher keeps it: the server sends its shot to everyone nearby.
 */
stock int Titan_GiantSoundTeam(TitanGiantSounds sounds, bool carried, bool firing, int ownerTeam)
{
	if (!carried || sounds == TitanGiantSounds_None || (firing && sounds == TitanGiantSounds_Minigun))
	{
		return ownerTeam;
	}
	return TITAN_GIANT_SOUND_TEAM;
}
