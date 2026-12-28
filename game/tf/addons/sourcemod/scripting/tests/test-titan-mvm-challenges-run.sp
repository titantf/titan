// Tests of which wave follows which in a run (titan-mvm-challenges/run-pure.sp, #3602).
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm-challenges/run-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: MvM bonus goals, the run",
	author = "Titan",
	description = "SourceMod tests of titan-mvm-challenges/run-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-challenges-run");
	Tests_Run("waves won one after the other", Test_Row);
	Tests_Run("a wave vote", Test_Vote);
	Tests_Run("a lost wave", Test_Lost);
	Tests_End();
}

void Test_Row()
{
	AssertTrue("wave 1", Run_IsNext(1, 0, false));
	AssertTrue("wave 2 after wave 1", Run_IsNext(2, 1, false));
	AssertFalse("wave 2 is no skip", Run_Skips(2, 1, false));
	AssertFalse("wave 1 again is no skip", Run_Skips(1, 7, true));
}

void Test_Vote()
{
	AssertFalse("the same wave again, after a win", Run_IsNext(3, 3, false));
	AssertFalse("back is no skip", Run_Skips(3, 3, false));
	AssertFalse("ahead", Run_IsNext(8, 2, false));
	AssertTrue("ahead is a skip", Run_Skips(8, 2, false));
	AssertFalse("the next one, but this one was not won", Run_IsNext(3, 2, true));
	AssertTrue("which is a skip too", Run_Skips(3, 2, true));
	AssertTrue("a run that starts at wave 5", Run_Skips(5, 0, false));
}

void Test_Lost()
{
	AssertFalse("played again", Run_IsNext(4, 4, true));
	AssertFalse("is no skip", Run_Skips(4, 4, true));
}
