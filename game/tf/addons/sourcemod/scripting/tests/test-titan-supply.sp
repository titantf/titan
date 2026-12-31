// Tests of the pure parts of titan-supply: how often supplies come
// (titan-supply/rate_pure.sp, #381), the searchable containers
// (titan-supply/containers_pure.sp, #339, #179), which glows need an aim trace
// (titan-supply/outline_pure.sp) and where a player goes that a supply spawned
// on (titan-supply/unstick_pure.sp, #4796).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/number>
#include <titan/common/format>

#include "harness.sp"
#include "../titan-supply/rate_pure.sp"
#include "../titan-supply/containers_pure.sp"
#include "../titan-supply/outline_pure.sp"
#include "../titan-supply/unstick_pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-supply",
	author = "Titan",
	description = "SourceMod tests of the supply rates and the searchable containers",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-supply");
	Tests_Run("Rate_Percent", Test_Percent);
	Tests_Run("Rate_ItemBoxOdds", Test_ItemBoxOdds);
	Tests_Run("Rate_Advance", Test_Advance);
	Tests_Run("Rate_BoostNext", Test_BoostNext);
	Tests_Run("Container_Comes", Test_ContainerComes);
	Tests_Run("Container_FindText", Test_FindText);
	Tests_Run("Outline_InReach", Test_OutlineInReach);
	Tests_Run("Unstick_Move", Test_UnstickMove);
	Tests_End();
}

void Test_Percent()
{
	AssertEq("an effect that does not run is the normal rate", Rate_Percent(0), 100);
	AssertEq("a wrong number is the normal rate", Rate_Percent(-50), 100);
	AssertEq("twice as often", Rate_Percent(200), 200);
	AssertEq("less often", Rate_Percent(50), 50);
	AssertEq("never more than the most", Rate_Percent(100000), RATE_MOST);
	AssertEq("no weekend, no event", Rate_Both(0, 0), 100);
	AssertEq("weekend", Rate_Both(150, 0), 150);
	AssertEq("event on a weekday", Rate_Both(0, 200), 200);
	AssertEq("event at the weekend", Rate_Both(150, 200), 300);
}

void Test_ItemBoxOdds()
{
	AssertEq("weekday", Rate_ItemBoxOdds(100), 30);
	AssertEq("weekend", Rate_ItemBoxOdds(150), 20);
	AssertEq("weekend with an event", Rate_ItemBoxOdds(300), 10);
	AssertEq("no percent is the weekday", Rate_ItemBoxOdds(0), 30);
	AssertEq("every spot keeps a number of its own", Rate_ItemBoxOdds(5000), ITEMBOX_SPOTS);
}

/** Ticks of 10 seconds until a wait is over. The event runs from tick `from` up to and without tick `to`. */
static int Ticks(float wait, int percent, int from, int to)
{
	float waited;
	int tick;
	while (waited < wait && tick < 1000)
	{
		waited = Rate_Advance(waited, 10.0, tick >= from && tick < to ? percent : 100);
		tick++;
	}
	return tick;
}

void Test_Advance()
{
	AssertEq("no event: the whole wait", Ticks(1800.0, 200, 0, 0), 180);
	AssertEq("200 percent for the whole map: half the wait", Ticks(1800.0, 200, 0, 1000), 90);
	AssertEq("an event that starts halfway", Ticks(1800.0, 200, 90, 1000), 135);
	AssertEq("an event that ends after a quarter of the map", Ticks(1800.0, 200, 0, 45), 135);
	AssertEq("half as often", Ticks(1800.0, 50, 0, 1000), 360);
}

void Test_BoostNext()
{
	AssertEq("no boost level, no drop", Rate_BoostNext(5000, 1000, 0), 0);
	AssertEq("a new level waits a whole hour", Rate_BoostNext(0, 1000, 1), 4600);
	AssertEq("the wait goes on", Rate_BoostNext(4600, 3000, 1), 4600);
	AssertEq("a drop that is due stays due", Rate_BoostNext(4600, 9000, 1), 4600);
	AssertEq("more drops an hour shorten the wait", Rate_BoostNext(4600, 1000, 2), 2800);
}

void Test_ContainerComes()
{
	AssertTrue("the last number of the chance wins", Container_Comes(50, 50, 0, 2));
	AssertFalse("one more does not", Container_Comes(51, 50, 0, 2));
	AssertFalse("chance 0 never comes", Container_Comes(1, 0, 0, 2));
	AssertTrue("chance 100 always comes", Container_Comes(100, 100, 1, 2));
	AssertFalse("not over the most alive", Container_Comes(1, 100, 2, 2));
	AssertFalse("most 0 is off", Container_Comes(1, 100, 0, 0));
}

void Test_FindText()
{
	char text[96];
	Container_FindText(3, 0, 0, 0, text, sizeof(text));
	AssertStrEq("gems", text, "3 gems");
	Container_FindText(1, 0, 0, 0, text, sizeof(text));
	AssertStrEq("one gem", text, "1 gem");
	Container_FindText(0, 90, 0, 0, text, sizeof(text));
	AssertStrEq("three gems turned into credits", text, "$0.90");
	Container_FindText(0, 0, 1, 0, text, sizeof(text));
	AssertStrEq("a lucky coin", text, "1 lucky coin");
	Container_FindText(0, 0, 0, 1250, text, sizeof(text));
	AssertStrEq("XP", text, "1,250 XP");
	Container_FindText(2, 0, 2, 100, text, sizeof(text));
	AssertStrEq("all of them", text, "2 gems, 2 lucky coins, 100 XP");
	Container_FindText(0, 0, 0, 0, text, sizeof(text));
	AssertStrEq("nothing", text, "");
}

/** A player with the eyes 64 units over the floor and a prop `away` units from them. 2.5 and 15.0 are the loot distances of globals.sp. */
static bool InReach(float away, float height, float distance)
{
	float eye[3], pos[3];
	eye[2] = 64.0;
	pos[0] = away;
	pos[2] = height;
	return Outline_InReach(eye, pos, distance);
}

void Test_OutlineInReach()
{
	AssertTrue("an oddity at the feet", InReach(30.0, 0.0, 2.5));
	AssertTrue("an oddity at the loot distance", InReach(125.0, 0.0, 2.5));
	AssertFalse("an oddity across the map", InReach(1000.0, 0.0, 2.5));
	AssertTrue("a supply drop at its aim distance", InReach(750.0, 0.0, 15.0));
	AssertTrue("the top of the Christmas tree, its foot 387 lower", InReach(750.0, 64.0 - 387.0, 15.0));
	AssertFalse("a supply drop farther than its glow is seen", InReach(1501.0, 0.0, 15.0));
}

void Test_UnstickMove()
{
	float move[3];
	Unstick_Move(0, move);
	AssertTrue("the first try is one step to +Y", FloatAbs(move[0]) < 0.01 && FloatAbs(move[1] - UNSTICK_STEP) < 0.01);
	Unstick_Move(4, move);
	AssertTrue("the other side comes before a second step", FloatAbs(move[1] + UNSTICK_STEP) < 0.01);
	Unstick_Move(UNSTICK_WAYS - 1, move);
	AssertTrue("up is the last way of a step", move[0] == 0.0 && move[1] == 0.0 && move[2] == UNSTICK_STEP);
	Unstick_Move(UNSTICK_WAYS, move);
	AssertTrue("then two steps to +Y", FloatAbs(move[1] - 2.0 * UNSTICK_STEP) < 0.01);
	Unstick_Move(UNSTICK_TRIES - 1, move);
	AssertTrue("the last try is as far as it goes", move[2] == UNSTICK_STEP * float(UNSTICK_STEPS));
}
