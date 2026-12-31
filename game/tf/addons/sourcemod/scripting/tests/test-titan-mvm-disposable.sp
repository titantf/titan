// Tests of the pure rules of titan-mvm's limit on disposable sentries (titan-mvm/disposable-pure.sp, #3467): how many
// levels are sold, and which sentry goes. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/disposable-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm disposable sentries",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/disposable-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-disposable");
	Tests_Run("levels sold", Test_Levels);
	Tests_Run("auto-upgrade stops", Test_Auto);
	Tests_Run("the one that goes", Test_Oldest);
	Tests_End();
}

void Test_Levels()
{
	AssertEq("one for each level: the first", Disposable_Levels(0.0, 1.0, 1), 1);
	AssertEq("the second", Disposable_Levels(1.0, 1.0, 1), 1);
	AssertEq("not the third", Disposable_Levels(2.0, 1.0, 1), 0);
	AssertEq("three at once are two", Disposable_Levels(0.0, 1.0, 3), 2);
	AssertEq("two for each level: the first", Disposable_Levels(0.0, 2.0, 1), 1);
	AssertEq("not the second", Disposable_Levels(2.0, 2.0, 1), 0);
	AssertEq("four at once are one", Disposable_Levels(0.0, 2.0, 4), 1);
	AssertEq("four for each level: the first is sold", Disposable_Levels(0.0, 4.0, 1), 1);
	AssertEq("not the second", Disposable_Levels(4.0, 4.0, 1), 0);
	AssertEq("bought before the limit was there", Disposable_Levels(8.0, 2.0, 1), 0);
	AssertEq("a list without a number", Disposable_Levels(0.0, 0.0, 5), 2);
	AssertEq("nothing asked", Disposable_Levels(0.0, 1.0, 0), 0);
}

/** Auto-upgrade buys one level at a time and looks before each (Disposable_Full), whatever a level gives (#5133). */
void Test_Auto()
{
	AssertEq("one for each level", AutoLevels(0.0, 1.0), 2);
	AssertEq("one of them bought by hand", AutoLevels(1.0, 1.0), 1);
	AssertEq("two for each level", AutoLevels(0.0, 2.0), 1);
	AssertEq("four for each level", AutoLevels(0.0, 4.0), 1);
	AssertEq("both bought by hand", AutoLevels(2.0, 1.0), 0);
	AssertEq("more than allowed", AutoLevels(8.0, 2.0), 0);
}

int AutoLevels(float total, float each)
{
	int levels = 0;
	while (levels < 10 && Disposable_Levels(total, 1.0, 1) > 0)
	{
		levels++;
		total += each;
	}
	return levels;
}

void Test_Oldest()
{
	float built[5] = { 30.0, 12.5, 40.0, 12.0, 50.0 };
	AssertEq("two may stand", Disposable_TooOld(built, 2, 2), -1);
	AssertEq("the oldest of three", Disposable_TooOld(built, 3, 2), 1);
	AssertEq("the oldest of five", Disposable_TooOld(built, 5, 2), 3);
	AssertEq("a new one is built: one of two goes", Disposable_TooOld(built, 2, 1), 1);
	AssertEq("none there", Disposable_TooOld(built, 0, 1), -1);
}
