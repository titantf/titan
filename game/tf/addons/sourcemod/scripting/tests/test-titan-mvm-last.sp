// Tests of the pure rules of titan-mvm's last-robot callouts (titan-mvm/last-pure.sp, #883):
// when the outlines go on, how many robots get one and which first, the !spot wait, the nearest robots and the
// marker text. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/last-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm last-robot callouts",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/last-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-last");
	Tests_Run("Last_ShouldMark", Test_ShouldMark);
	Tests_Run("Last_MarkCount", Test_MarkCount);
	Tests_Run("Last_Rank", Test_Rank);
	Tests_Run("Last_Pick", Test_Pick);
	Tests_Run("Last_SpotWait", Test_SpotWait);
	Tests_Run("Last_Nearest", Test_Nearest);
	Tests_Run("Last_Label", Test_Label);
	Tests_End();
}

void Test_ShouldMark()
{
	AssertTrue("3 left of 3", Last_ShouldMark(3, true, 3));
	AssertTrue("1 left", Last_ShouldMark(3, true, 1));
	AssertFalse("4 left", Last_ShouldMark(3, true, 4));
	AssertFalse("none left", Last_ShouldMark(3, true, 0));
	AssertFalse("between waves", Last_ShouldMark(3, false, 2));
	AssertFalse("threshold 0", Last_ShouldMark(0, true, 1));
}

void Test_MarkCount()
{
	AssertEq("fewer than max", Last_MarkCount(3, 6), 3);
	AssertEq("more than max", Last_MarkCount(9, 6), 6);
	AssertEq("never over 12", Last_MarkCount(30, 40), LAST_MARK_MAX);
	AssertEq("none", Last_MarkCount(0, 6), 0);
	AssertEq("bad input", Last_MarkCount(-2, 6), 0);
}

void Test_Rank()
{
	AssertEq("a robot of the wave", Last_Rank(true, false), LAST_RANK_WAVE);
	AssertEq("a support or mission robot", Last_Rank(false, true), LAST_RANK_NONE);
	AssertEq("one icon for both", Last_Rank(true, true), LAST_RANK_MAYBE);
	AssertEq("not on the wave bar", Last_Rank(false, false), LAST_RANK_MAYBE);
}

void Test_Pick()
{
	// Seven robots that may be support robots are in the slots before the wave's last one.
	int ranks[10] = { 0, 1, 1, 1, 1, 1, 1, 1, 0, 2 };
	bool picked[10];
	AssertEq("at most 6", Last_Pick(ranks, picked, 10, 6), 6);
	AssertTrue("the wave's last robot", picked[9]);
	AssertTrue("then the others in slot order", picked[1] && picked[5]);
	AssertFalse("no room left", picked[6]);
	AssertFalse("a support robot", picked[8]);
	bool none[10];
	AssertEq("no outlines", Last_Pick(ranks, none, 10, 0), 0);
	AssertFalse("nobody", none[9]);
	int support[3] = { 0, 0, 0 };
	AssertEq("only support robots", Last_Pick(support, none, 3, 6), 0);
}

void Test_SpotWait()
{
	AssertEq("ready", Last_SpotWait(10.0, 12.0), 0);
	AssertEq("ready right now", Last_SpotWait(12.0, 12.0), 0);
	AssertEq("rounds up", Last_SpotWait(20.5, 12.0), 9);
	AssertEq("never used", Last_SpotWait(0.0, 3.0), 0);
}

void Test_Nearest()
{
	float distances[5] = { 900.0, 100.0, 500.0, 2000.0, 300.0 };
	int order[3];
	AssertEq("three nearest", Last_Nearest(distances, 5, order, 3), 3);
	AssertEq("nearest", order[0], 1);
	AssertEq("second", order[1], 4);
	AssertEq("third", order[2], 2);
	int few[3];
	AssertEq("only two robots", Last_Nearest(distances, 2, few, 3), 2);
	AssertEq("of two, nearest", few[0], 1);
	AssertEq("of two, second", few[1], 0);
	AssertEq("no robots", Last_Nearest(distances, 0, few, 3), 0);
}

void Test_Label()
{
	char label[32];
	Last_Label(false, false, label, sizeof(label));
	AssertStrEq("robot", label, "Robot");
	Last_Label(true, false, label, sizeof(label));
	AssertStrEq("giant", label, "Giant robot");
	Last_Label(true, true, label, sizeof(label));
	AssertStrEq("buster", label, "Sentry Buster");
}
