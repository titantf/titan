// Tests of the sounds of a contract's points
// (titan-missions/sidequest-point-sound-rules.sp, #1570): which change makes
// which sound, which contracts end with the capture sound and when the
// announcer speaks. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-missions/sidequest-rules.sp"
#include "../titan-missions/sidequest-point-sound-rules.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-missions point sounds",
	author = "Titan",
	description = "SourceMod tests of titan-missions/sidequest-point-sound-rules.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-missions-sq-pointsound");
	Tests_Run("SideQuest_PointChange", Test_PointChange);
	Tests_Run("SideQuest_PointWon", Test_PointWon);
	Tests_Run("SideQuest_PointMaySpeak", Test_PointMaySpeak);
	Tests_End();
}

void Test_PointChange()
{
	int red = SideQuest_PointState(2, false);
	int blu = SideQuest_PointState(3, false);
	int nobody = SideQuest_PointState(0, false);
	int both = SideQuest_PointState(0, true);
	AssertEq("contested wins over the holder", SideQuest_PointState(2, true), both);
	AssertEq("a team starts", SideQuest_PointChange(nobody, red, 100.0), SQ_POINT_START);
	AssertEq("it goes on: silent", SideQuest_PointChange(red, red, 100.0), SQ_POINT_QUIET);
	AssertEq("the other team takes over", SideQuest_PointChange(red, blu, 100.0), SQ_POINT_START);
	AssertEq("contested", SideQuest_PointChange(red, both, 100.0), SQ_POINT_BLOCKED);
	AssertEq("goes on after a contest", SideQuest_PointChange(both, red, 100.0), SQ_POINT_START);
	AssertEq("left alone", SideQuest_PointChange(red, nobody, 100.0), SQ_POINT_FALLBACK);
	AssertEq("a flip at once waits", SideQuest_PointChange(red, nobody, 0.5), SQ_POINT_QUIET);
}

void Test_PointWon()
{
	AssertTrue("a captured point", SideQuest_PointWon(SQ_KIND_CAPTURE, false, false, 0.0));
	AssertTrue("an escort at its goal", SideQuest_PointWon(SQ_KIND_ESCORT, false, false, 0.0));
	AssertTrue("a spot held until the clock", SideQuest_PointWon(SQ_KIND_DEFEND, false, true, 0.0));
	AssertTrue("a race to the point", SideQuest_PointWon(SQ_KIND_CAPTURE, true, false, 100.0));
	AssertTrue("a race the clock decided", !SideQuest_PointWon(SQ_KIND_CAPTURE, true, true, 60.0));
	AssertTrue("the hot zone ends at the clock", SideQuest_PointWon(SQ_KIND_HOTZONE, true, true, 40.0));
	AssertTrue("a Tank is no point", !SideQuest_PointWon(SQ_KIND_TANK, false, false, 0.0));
}

void Test_PointMaySpeak()
{
	AssertTrue("nothing of the match yet", SideQuest_PointMaySpeak(50.0, 0.0, 6.0));
	AssertTrue("right after a real point", !SideQuest_PointMaySpeak(50.0, 47.0, 6.0));
	AssertTrue("a while after it", SideQuest_PointMaySpeak(50.0, 44.0, 6.0));
}
