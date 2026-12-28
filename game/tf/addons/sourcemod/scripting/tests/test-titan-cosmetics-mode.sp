// Tests of titan-cosmetics/mode_pure.sp (#3735): skins, body colours and body sizes stay off in
// Prop Hunt, also on a map without the prefix. Runs on a server: game/tests/plugin-tests.sh.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-cosmetics/mode_pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: cosmetics and the game mode",
	author = "Titan",
	description = "SourceMod tests of titan-cosmetics/mode_pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-cosmetics-mode");
	Tests_Run("CosMode_IsPropHunt", Test_PropHunt);
	Tests_End();
}

public void Test_PropHunt()
{
	AssertTrue("a Prop Hunt map without the prefix", CosMode_IsPropHunt("spooky_ravine_a1", "Prop Hunt"));
	AssertTrue("a ph_ map", CosMode_IsPropHunt("ph_kakariko_b5", "Prop Hunt"));
	AssertTrue("a ph_ map before the server type is set", CosMode_IsPropHunt("ph_kakariko_b5", ""));
	AssertTrue("an arena_ map", CosMode_IsPropHunt("arena_sawmill", ""));
	AssertFalse("the same map in no mode", CosMode_IsPropHunt("spooky_ravine_a1", ""));
	AssertFalse("a boss mode", CosMode_IsPropHunt("vsh_dust_showdown", "Freak Fortress x10"));
	AssertFalse("a normal map", CosMode_IsPropHunt("koth_harvest_final", "Normal"));
}
