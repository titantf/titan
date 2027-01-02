// Tests of the weapon changes of x1000 that no stat of TF2 can make
// (game/server/plugins/tf2x1000/rework-pure.sp, titantf/Weapon-Multipliers#4). Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../../../../../server/plugins/tf2x1000/rework-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: tf2x1000 rework",
	author = "Titan",
	description = "SourceMod tests of tf2x1000/rework-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("tf2x1000-rework");
	Tests_Run("Rework_HeadHealth", Test_Heads);
	Tests_Run("Rework_BleedTime", Test_BleedTime);
	Tests_Run("Rework_Overheal", Test_Overheal);
	Tests_Run("Rework_Mmmph", Test_Mmmph);
	Tests_End();
}

int Heads(float listed, int heads, bool boots)
{
	return RoundToNearest(Rework_HeadHealth(listed, heads, boots));
}

void Test_Heads()
{
	AssertEq("no head adds nothing", Heads(5000.0, 0, false), 0);
	AssertEq("the first head is the health of the list", Heads(5000.0, 1, false), 0);
	AssertEq("two heads", Heads(5000.0, 2, false), 5000);
	AssertEq("four heads are 20,000 with the 5,000 of the list", Heads(5000.0, 4, false), 15000);
	AssertEq("more heads add no more", Heads(5000.0, 50, false), 15000);
	AssertEq("nothing with Demoman boots", Heads(5000.0, 4, true), 0);
	AssertEq("nothing for a sword without health", Heads(0.0, 4, false), 0);
}

void Test_BleedTime()
{
	AssertEq("a long bleed on a young map starts at once", RoundToNearest(Rework_BleedTime(5000.0, 90.0, false)), 90);
	AssertEq("a long bleed on an old map keeps its time", RoundToNearest(Rework_BleedTime(5000.0, 6000.0, false)), 5000);
	AssertEq("the own bleed lasts as long as in TF2", RoundToNearest(Rework_BleedTime(5000.0, 90.0, true)), 5);
	AssertEq("a short own bleed stays short", RoundToNearest(Rework_BleedTime(3.0, 90.0, true)), 3);
}

void Test_Overheal()
{
	AssertEq("a heal goes over the most health", Rework_Overheal(120, 125, 40.0), 160);
	AssertEq("to 1.5 times of it", Rework_Overheal(120, 125, 4000.0), 187);
	AssertEq("a player above that loses nothing", Rework_Overheal(900, 125, 40.0), 900);
	AssertEq("no heal", Rework_Overheal(50, 125, 0.0), 50);
	AssertEq("a heal above what an int holds", Rework_Overheal(50, 200000, 1.0e12), 300000);
}

void Test_Mmmph()
{
	AssertEq("a third of the gain", RoundToNearest(Rework_Mmmph(10.0, 40.0)), 20);
	AssertEq("a bar that runs out stays as it is", RoundToNearest(Rework_Mmmph(40.0, 30.0)), 30);
}
