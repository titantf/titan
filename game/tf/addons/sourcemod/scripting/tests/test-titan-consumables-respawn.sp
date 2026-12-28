// Tests of titan-consumables/respawn_pure.sp (#3734): the items that respawn a player are
// refused in Super Zombie Fortress, where a respawn makes a survivor a zombie, and for the VIP
// of Mobster VIP and the giant robot of Stop That Tank, who would lose the role (#3850, #3901).
// Runs on a server: game/tests/plugin-tests.sh.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-consumables/respawn_pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: consumables that respawn a player",
	author = "Titan",
	description = "SourceMod tests of titan-consumables/respawn_pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-consumables-respawn");
	Tests_Run("Super Zombie Fortress", Test_ZombieFortress);
	Tests_Run("Other modes", Test_OtherModes);
	Tests_Run("The VIP of Mobster VIP", Test_Vip);
	Tests_Run("The giant robot of Stop That Tank", Test_Giant);
	Tests_End();
}

public void Test_ZombieFortress()
{
	AssertTrue("the Reanimator", Respawn_ChangesSide("Super Zombie Fortress", "Item_Reanimate"));
	AssertTrue("the Space Warp", Respawn_ChangesSide("Super Zombie Fortress", "Item_SpaceWarp"));
	AssertTrue("Change Class", Respawn_ChangesSide("Super Zombie Fortress", "Item_ChangeClass"));
	AssertTrue("Rise from the Dead", Respawn_ChangesSide("Super Zombie Fortress", "Item_RiseFromTheDead"));
	AssertFalse("the Random Teleport does not respawn", Respawn_ChangesSide("Super Zombie Fortress", "Item_RandomTeleport"));
	AssertFalse("the Call of Sentry does not respawn", Respawn_ChangesSide("Super Zombie Fortress", "Item_CallOfSentry"));
}

public void Test_OtherModes()
{
	AssertFalse("no server type", Respawn_ChangesSide("", "Item_Reanimate"));
	AssertFalse("Zombie Mod", Respawn_ChangesSide("Zombie Mod", "Item_ChangeClass"));
	AssertFalse("Freak Fortress", Respawn_ChangesSide("Freak Fortress x10", "Item_Reanimate"));
	AssertFalse("Slender Fortress has its own rules", Respawn_ChangesSide("Slender Fortress", "Item_SpaceWarp"));
}

public void Test_Vip()
{
	AssertTrue("the Space Warp", Respawn_EndsVip("models/vip_mobster/player/mobster.mdl", "Item_SpaceWarp"));
	AssertTrue("Change Class", Respawn_EndsVip("models/vip_mobster/player/mobster.mdl", "Item_ChangeClass"));
	AssertFalse("the Random Teleport does not respawn", Respawn_EndsVip("models/vip_mobster/player/mobster.mdl", "Item_RandomTeleport"));
	AssertFalse("a player with the model of the game", Respawn_EndsVip("", "Item_SpaceWarp"));
	AssertFalse("another custom model", Respawn_EndsVip("models/bots/scout/bot_scout.mdl", "Item_ChangeClass"));
}

public void Test_Giant()
{
	AssertTrue("the Space Warp", Respawn_EndsGiant("Stop That Tank", true, "Item_SpaceWarp"));
	AssertTrue("Change Class", Respawn_EndsGiant("Stop That Tank", true, "Item_ChangeClass"));
	AssertFalse("the Random Teleport does not respawn", Respawn_EndsGiant("Stop That Tank", true, "Item_RandomTeleport"));
	AssertFalse("an ordinary player", Respawn_EndsGiant("Stop That Tank", false, "Item_ChangeClass"));
	AssertFalse("a giant of another mode", Respawn_EndsGiant("x1000", true, "Item_ChangeClass"));
}
