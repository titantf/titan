// Tests of the numbers of x1000 that TF2 cannot hold or send
// (game/server/plugins/tf2x1000/limits-pure.sp, titantf/titan#3433, #3434, #3435). Run by
// `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../../../../../server/plugins/tf2x1000/limits-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: tf2x1000 limits",
	author = "Titan",
	description = "SourceMod tests of tf2x1000/limits-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("tf2x1000-limits");
	Tests_Run("Limits_CritsShown", Test_Crits);
	Tests_Run("Limits_EventNumber", Test_Events);
	Tests_Run("Limits_Clip", Test_Clips);
	Tests_Run("Limits_ShotgunAmmo", Test_ShotgunAmmo);
	Tests_End();
}

void Test_Crits()
{
	AssertEq("1,000 crits stay under TF2's 35", Limits_CritsShown(1000), 34);
	AssertEq("a few are all in TF2's count", Limits_CritsShown(12), 12);
	AssertEq("none", Limits_CritsShown(0), 0);
	AssertEq("never below 0", Limits_CritsShown(-2), 0);
}

void Test_Events()
{
	AssertEq("a full Machina shot", Limits_EventNumber(226500), 32767);
	AssertEq("65,536 would be no damage", Limits_EventNumber(65536), 32767);
	AssertEq("the most that fits", Limits_EventNumber(32767), 32767);
	AssertEq("a normal hit", Limits_EventNumber(120), 120);
}

void Test_Clips()
{
	AssertEq("new Cleaner's Carbine: 25 x 0.6", Limits_Clip(20, 0.8, 0.6), 15);
	AssertEq("the same one after a locker", Limits_Clip(15, 0.6, 0.6), 15);
	AssertEq("new Revolver", Limits_Clip(6, 1.0, 1000.0), 6000);
	AssertEq("the same one after a locker", Limits_Clip(6000, 1000.0, 1000.0), 6000);
	AssertEq("Force-A-Nature: 6 x 0.2", Limits_Clip(2, 0.34, 0.2), 1);
	AssertEq("a clip never ends up empty", Limits_Clip(12, 1.0, 0.01), 1);
	AssertEq("loaded while firing", Limits_Clip(0, 1.0, 75.0), 0);
	AssertEq("no clip", Limits_Clip(-1, 1.0, 10.0), -1);
	AssertEq("a stat of 0 changes nothing", Limits_Clip(6, 1.0, 0.0), 6);
}

void Test_ShotgunAmmo()
{
	char name[64] = "maxammo secondary increased";
	char listed[64];
	AssertFalse("a Soldier's shotgun", Limits_ShotgunAmmo("tf_weapon_shotgun", false, name, listed, sizeof(listed)));
	AssertFalse("an Engineer's Pistol", Limits_ShotgunAmmo("tf_weapon_pistol", true, name, listed, sizeof(listed)));
	AssertTrue("an Engineer's shotgun", Limits_ShotgunAmmo("tf_weapon_shotgun_primary", true, name, listed, sizeof(listed)));
	AssertTrue("gives primary ammo", StrEqual(name, "maxammo primary increased"));
	AssertTrue("instead of secondary ammo", StrEqual(listed, "maxammo secondary increased"));
	AssertTrue("a Soldier's Strange one", Limits_ShotgunAmmo("tf_weapon_shotgun", false, name, listed, sizeof(listed)));
	AssertTrue("gives secondary ammo", StrEqual(name, "maxammo secondary increased"));
	name = "damage bonus";
	AssertFalse("no other stat", Limits_ShotgunAmmo("tf_weapon_shotgun", true, name, listed, sizeof(listed)));
}
