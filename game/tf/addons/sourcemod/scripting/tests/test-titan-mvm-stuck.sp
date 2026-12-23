// Tests of the pure rules of titan-mvm's stuck robot watch (titan-mvm/stuck-pure.sp, #1543): who
// counts as stuck, who is left alone, and when a robot is moved or removed.
// The same cases run in CI from scripts/game/mvm-stuck.test.ts.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/stuck-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm stuck robots",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/stuck-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-stuck");
	Tests_Run("Stuck_Wait", Test_Wait);
	Tests_Run("Stuck_Decide", Test_Decide);
	Tests_End();
}

void Test_Wait()
{
	AssertEq("a walking robot", Stuck_Wait(false, false), 10);
	AssertEq("a Sniper, Engineer, Spy or Medic", Stuck_Wait(true, false), 20);
	AssertEq("a door or defender in the way", Stuck_Wait(false, true), 30);
}

void Test_Decide()
{
	AssertEq("stuck 10 s", Stuck_Decide(10, 7, 0, false, false), STUCK_MOVE);
	AssertEq("not yet", Stuck_Decide(9, 7, 0, false, false), STUCK_LEAVE);
	AssertEq("stands on purpose", Stuck_Decide(300, 0, 0, false, false), STUCK_LEAVE);
	AssertEq("its bot only just reports it", Stuck_Decide(300, 2, 0, false, false), STUCK_LEAVE);
	AssertEq("a Sniper gets longer", Stuck_Decide(15, 12, 0, true, false), STUCK_LEAVE);
	AssertEq("a stuck Sniper", Stuck_Decide(20, 12, 0, true, false), STUCK_MOVE);
	AssertEq("a door may open", Stuck_Decide(29, 20, 0, false, true), STUCK_LEAVE);
	AssertEq("second move", Stuck_Decide(10, 7, 1, false, false), STUCK_MOVE);
	AssertEq("still stuck after two moves", Stuck_Decide(10, 7, 2, false, false), STUCK_REMOVE);
	AssertEq("standing after two moves", Stuck_Decide(60, 0, 2, false, false), STUCK_LEAVE);
}
