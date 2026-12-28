// Tests of the pure rules of titan-mvm's !buffs (titan-mvm/buffs-pure.sp, #2006): prices, limits, strengths and
// what a player can put towards a team buff. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/buffs-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm buffs",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/buffs-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-buffs");
	Tests_Run("prices", Test_Prices);
	Tests_Run("which is which", Test_Kinds);
	Tests_Run("strengths", Test_Strengths);
	Tests_Run("chipping in", Test_Pledge);
	Tests_Run("time left", Test_Left);
	Tests_Run("a canteen ends first", Test_Keep);
	Tests_End();
}

void Test_Prices()
{
	AssertEq("the first one", Buffs_Price(BUFFS_DAMAGE, 0), 3000);
	AssertEq("twice as much", Buffs_Price(BUFFS_DAMAGE, 1), 6000);
	AssertEq("and again", Buffs_Price(BUFFS_DAMAGE, 2), 12000);
	AssertEq("the limit", Buffs_Price(BUFFS_DAMAGE, 3), 0);
	AssertEq("far past it", Buffs_Price(BUFFS_DAMAGE, 40), 0);
	AssertEq("less than nothing", Buffs_Price(BUFFS_DAMAGE, -1), 0);
	AssertEq("no such item", Buffs_Price(BUFFS_COUNT, 0), 0);
	AssertEq("no such item either", Buffs_Price(-1, 0), 0);
	for (int item = 0; item < BUFFS_COUNT; item++)
	{
		AssertTrue("for sale at least twice", Buffs_Limit(item) >= 2);
		AssertTrue("well above the station", Buffs_Price(item, 0) >= 1500);
	}
}

void Test_Kinds()
{
	AssertFalse("move speed is for the player", Buffs_IsTeam(BUFFS_SPEED));
	AssertTrue("speed for the team", Buffs_IsTeam(BUFFS_TEAM_SPEED));
	AssertTrue("uber", Buffs_IsTeam(BUFFS_TEAM_UBER));
	AssertFalse("repair", Buffs_IsTeam(BUFFS_REPAIR));
	AssertEq("typed", Buffs_Find("crits"), BUFFS_TEAM_CRITS);
	AssertEq("typed in capitals", Buffs_Find("REPAIR"), BUFFS_REPAIR);
	AssertEq("typed wrong", Buffs_Find("pierogi"), -1);
	char name[48];
	for (int item = 0; item < BUFFS_COUNT; item++)
	{
		Buffs_Name(item, name, sizeof(name));
		AssertTrue("has a name", name[0] != '\0');
	}
	AssertTrue("crits last", Buffs_Seconds(BUFFS_TEAM_CRITS) > 0.0);
	AssertTrue("a heal does not", Buffs_Seconds(BUFFS_TEAM_HEAL) == 0.0);
}

void Test_Strengths()
{
	AssertTrue("no damage bought", Buffs_DamageOut(0) == 1.0);
	AssertEq("most damage", RoundToNearest(Buffs_DamageOut(3) * 100.0), 145);
	AssertEq("most resistance", RoundToNearest(Buffs_DamageIn(3) * 100.0), 70);
	AssertEq("fastest reload", RoundToNearest(Buffs_ReloadTime(3) * 100.0), 55);
	AssertEq("fastest", RoundToNearest(Buffs_MoveSpeed(2) * 100.0), 120);
	AssertEq("most health", RoundToNearest(Buffs_Regen(3)), 6);
}

void Test_Pledge()
{
	AssertEq("a part", Buffs_Pledge(2000, 9000, 0, 8000), 2000);
	AssertEq("not more than is missing", Buffs_Pledge(5000, 9000, 0, 3000), 3000);
	AssertEq("not more than they have", Buffs_Pledge(5000, 4000, 0, 8000), 4000);
	AssertEq("what they put in before counts", Buffs_Pledge(5000, 4000, 3000, 8000), 1000);
	AssertEq("nothing left", Buffs_Pledge(5000, 3000, 3000, 8000), 0);
	AssertEq("less than nothing", Buffs_Pledge(-5000, 3000, 0, 8000), 0);
}

void Test_Left()
{
	AssertEq("rounded up", Buffs_Left(10.5, 2.0), 9);
	AssertEq("over", Buffs_Left(10.0, 10.0), 0);
	AssertEq("long over", Buffs_Left(0.0, 500.0), 0);
}

void Test_Keep()
{
	AssertTrue("the first one", Buffs_KeepUntil(0.0, 100.0, 8.0) == 108.0);
	AssertTrue("a longer one counts", Buffs_KeepUntil(103.0, 100.0, 8.0) == 108.0);
	AssertTrue("a shorter one does not add up", Buffs_KeepUntil(108.0, 102.0, 5.0) == 108.0);
	AssertTrue("the rest", Buffs_KeepLeft(108.0, 102.0) == 6.0);
	AssertTrue("it ran out by itself", Buffs_KeepLeft(108.0, 108.0) == 0.0);
	AssertTrue("a moment before", Buffs_KeepLeft(108.0, 107.95) == 0.0);
	AssertTrue("long over", Buffs_KeepLeft(108.0, 500.0) == 0.0);
	AssertTrue("never had one", Buffs_KeepLeft(0.0, 500.0) == 0.0);
}
