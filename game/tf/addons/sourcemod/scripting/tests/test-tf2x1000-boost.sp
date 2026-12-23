// Tests of the pure maths that give a picked-up weapon its x1000 stats
// (game/server/plugins/tf2x1000/boost-pure.sp, titantf/titan#1601). Run by
// `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../../../../../server/plugins/tf2x1000/boost-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: tf2x1000 boost",
	author = "Titan",
	description = "SourceMod tests of tf2x1000/boost-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("tf2x1000-boost");
	Tests_Run("Boost_PartOf", Test_Parts);
	Tests_Run("Boost_TakesList", Test_TakesList);
	Tests_Run("Boost_WeaponOf", Test_Weapons);
	Tests_Run("Boost_Seconds", Test_Seconds);
	Tests_Run("Boost_Combine", Test_Combine);
	Tests_Run("Boost_Cap", Test_Cap);
	Tests_End();
}

/** A float in thousandths, so AssertEq can compare it. */
static int Milli(float value)
{
	return RoundToNearest(value * 1000.0);
}

void Test_Parts()
{
	char name[64];
	for (int part = 0; part < BoostPart_Count; part++)
	{
		Boost_PartName(part, name, sizeof(name));
		AssertEq(name, Boost_PartOf(name), part);
	}
	AssertEq("any other stat", Boost_PartOf("health regen"), -1);
}

/** Does the list's value replace the weapon's own? */
static bool Takes(const char[] attribute, float own, float list, bool has = true)
{
	return Boost_TakesList(Boost_StatOf(attribute), own, has, list);
}

void Test_TakesList()
{
	AssertTrue("faster attacks", Takes("fire rate bonus", 0.6, 0.3));
	AssertFalse("the robot attacks faster", Takes("fire rate bonus", 0.2, 0.3));
	AssertFalse("slower attacks", Takes("fire rate penalty", 1.0, 10.0));
	AssertTrue("bigger clip", Takes("clip size bonus", 1.5, 6.0));
	AssertFalse("less health", Takes("max health additive penalty", 0.0, -15000.0));
	AssertTrue("more health", Takes("max health additive bonus", 25.0, 5000.0));
	AssertFalse("more damage taken", Takes("dmg taken increased", 1.0, 21.0));
	AssertTrue("stickies arm sooner", Takes("sticky arm time bonus", 0.0, -1.6));
	AssertTrue("a switch the weapon has not", Takes("can overload", 1.0, 1.0, false));
	AssertFalse("a switch the robot set", Takes("auto fires full clip", 0.0, 1.0));
	AssertEq("no health bonus is 0", Milli(Boost_None(BoostStat_HighNumber)), 0);
	AssertEq("no clip bonus is x1", Milli(Boost_None(BoostStat_HighFactor)), 1000);
}

void Test_Weapons()
{
	int shotgun = Boost_WeaponOf("tf_weapon_shotgun_soldier");
	AssertTrue("shotgun", shotgun != -1);
	AssertTrue("Rescue Ranger is not a shotgun", Boost_WeaponOf("tf_weapon_shotgun_building_rescue") != shotgun);
	AssertTrue("Direct Hit is a rocket launcher",
		Boost_WeaponOf("tf_weapon_rocketlauncher_directhit") == Boost_WeaponOf("tf_weapon_rocketlauncher"));
	AssertTrue("Dragon's Fury is not", Boost_WeaponOf("tf_weapon_rocketlauncher_fireball") != Boost_WeaponOf("tf_weapon_rocketlauncher"));
	AssertEq("Medi Gun does no damage", Boost_WeaponOf("tf_weapon_medigun"), -1);
}

void Test_Seconds()
{
	AssertEq("half", Milli(Boost_Seconds(0.8, 0.5)), 400);
	AssertEq("0 is every tick", Milli(Boost_Seconds(0.8, 0.0)), 15);
	AssertEq("negative is every tick", Milli(Boost_Seconds(0.8, -99.0)), 15);
}

void Test_Combine()
{
	AssertEq("normal robot", Milli(Boost_Combine(20.0, 1.0, 1.0)), 20000);
	AssertEq("giant x3", Milli(Boost_Combine(5.0, 3.0, 3.0)), 15000);
	AssertEq("a robot with weak damage", Milli(Boost_Combine(20.0, 0.5, 0.5)), 20000);
	AssertEq("a copy of an x1000 weapon", Milli(Boost_Combine(20.0, 20.0, 1.0)), 20000);
	AssertEq("the weapon's own is better", Milli(Boost_Combine(1.0, 4.0, 1.0)), 4000);
}

void Test_Cap()
{
	// Wrench: 65 damage, 0.8 s
	int wrench = Boost_WeaponOf("tf_weapon_wrench");
	AssertEq("within the limits", Milli(Boost_Cap(wrench, 10.0, 1.0, 1.0, 10.0, 1.0, 1.0)), 10000);
	AssertEq("3000 a second", RoundToNearest(Boost_Cap(wrench, 60.0, 1.0, 1.0, 20.0, 1.0, 1.0) * 65.0 / 0.8), 3000);
	AssertEq("the robot's attack speed counts", RoundToNearest(Boost_Cap(wrench, 60.0, 0.5, 1.0, 20.0, 1.0, 1.0) * 65.0 / 0.4), 3000);
	AssertEq("6000 a hit", RoundToNearest(Boost_Cap(wrench, 200.0, 10.0, 1.0, 20.0, 1.0, 1.0) * 65.0), 6000);
	AssertEq("a list value over the limit stays", Milli(Boost_Cap(wrench, 150.0, 1.0, 1.0, 50.0, 1.0, 1.0)), 50000);
	AssertEq("own damage over the limit does not", RoundToNearest(Boost_Cap(wrench, 5000.0, 1.0, 1.0, 10.0, 1.0, 1.0) * 65.0 / 0.8), 3000);

	// Rocket launcher: 90 damage, 0.8 s, splash
	int rocket = Boost_WeaponOf("tf_weapon_rocketlauncher");
	AssertEq("2000 a second with splash", RoundToNearest(Boost_Cap(rocket, 60.0, 1.0, 1.0, 5.0, 1.0, 1.0) * 90.0 / 0.8), 2000);

	// Scattergun: 60 damage with all pellets, 0.625 s
	int scattergun = Boost_WeaponOf("tf_weapon_scattergun");
	AssertEq("more pellets count", RoundToNearest(Boost_Cap(scattergun, 90.0, 1.0, 2.0, 5.0, 1.0, 1.0) * 120.0 / 0.625), 3000);
	AssertEq("an unknown weapon gets the list's", Milli(Boost_Cap(-1, 90.0, 1.0, 1.0, 5.0, 1.0, 1.0)), 5000);
}
