// Tests of who counts and when items work in Slender Fortress
// (include/titan/slender.inc, #1731, #1732, #2601, #2965, #3226, #1417).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/slender>

#include "harness.sp"

public Plugin myinfo =
{
	name = "Titan tests: Slender",
	author = "Titan",
	description = "SourceMod tests of titan/slender.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int errMax)
{
	TitanSlender_MarkOptional();
	return APLRes_Success;
}

public void OnPluginStart()
{
	Tests_Begin("titan-slender");
	Tests_Run("TitanSlender_RoundRuns", Test_RoundRuns);
	Tests_Run("TitanSlender_Finished", Test_Finished);
	Tests_Run("TitanSlender_Counts", Test_Counts);
	Tests_Run("TitanSlender_Won", Test_Won);
	Tests_Run("TitanSlender_GoalCode", Test_GoalCode);
	Tests_Run("TitanSlender_Unseen", Test_Unseen);
	Tests_Run("without the mode's plugin", Test_NoMode);
	Tests_End();
}

void Test_RoundRuns()
{
	AssertFalse("invalid", TitanSlender_RoundRuns(TitanSlender_Invalid));
	AssertFalse("waiting for players", TitanSlender_RoundRuns(TitanSlender_Waiting));
	AssertFalse("intro", TitanSlender_RoundRuns(TitanSlender_Intro));
	AssertTrue("grace", TitanSlender_RoundRuns(TitanSlender_Grace));
	AssertTrue("active", TitanSlender_RoundRuns(TitanSlender_Active));
	AssertTrue("escape", TitanSlender_RoundRuns(TitanSlender_Escape));
	AssertFalse("outro", TitanSlender_RoundRuns(TitanSlender_Outro));
	char name[16];
	TitanSlender_RoundName(TitanSlender_Active, name, sizeof(name));
	AssertStrEq("name", name, "active");
}

void Test_Finished()
{
	AssertTrue("got out, the round runs", TitanSlender_Finished(TitanSlender_Escape, true));
	AssertTrue("got out before the exit opens for all", TitanSlender_Finished(TitanSlender_Active, true));
	AssertTrue("got out, the win is paid", TitanSlender_Finished(TitanSlender_Outro, true));
	AssertFalse("still inside", TitanSlender_Finished(TitanSlender_Escape, false));
	AssertFalse("inside when the round ended", TitanSlender_Finished(TitanSlender_Outro, false));
	AssertFalse("the intro of the next round", TitanSlender_Finished(TitanSlender_Intro, true));
	AssertFalse("waiting for players", TitanSlender_Finished(TitanSlender_Waiting, true));
	AssertFalse("no round", TitanSlender_Finished(TitanSlender_Invalid, true));
}

void Test_Counts()
{
	AssertTrue("in the round", TitanSlender_Counts(true, false, false, false, false, false));
	AssertTrue("escaped, a ghost on RED", TitanSlender_Counts(true, false, true, false, true, false));
	AssertFalse("on BLU", TitanSlender_Counts(false, true, false, false, false, false));
	AssertFalse("caught, not moved yet", TitanSlender_Counts(true, true, false, false, false, false));
	AssertFalse("caught, still in the death cam", TitanSlender_Counts(true, false, false, false, false, true));
	AssertFalse("ghost", TitanSlender_Counts(true, false, true, false, false, false));
	AssertFalse("proxy", TitanSlender_Counts(true, false, false, true, false, false));
	bool caught = TitanSlender_Counts(true, false, false, false, false, true);
	AssertFalse("RED wins while the boss has this player", TitanSlender_Won(2, caught));
}

void Test_Won()
{
	AssertTrue("got out, RED won", TitanSlender_Won(2, true));
	AssertFalse("caught or waiting, RED won", TitanSlender_Won(2, false));
	AssertFalse("caught or waiting, the boss won", TitanSlender_Won(3, false));
	AssertFalse("still on RED, the boss won", TitanSlender_Won(3, true));
}

void Test_GoalCode()
{
	AssertTrue("pages", TitanSlender_GoalCode("sf_finditem"));
	AssertTrue("escape", TitanSlender_GoalCode("sf_escape"));
	AssertTrue("survive", TitanSlender_GoalCode("win_round"));
	AssertFalse("kills", TitanSlender_GoalCode("kill"));
	AssertFalse("points", TitanSlender_GoalCode("capture"));
	AssertFalse("XP", TitanSlender_GoalCode("earn_xp"));
}

void Test_Unseen()
{
	AssertTrue("both in the round", TitanSlender_Unseen(true, true, false));
	AssertFalse("the other one got out", TitanSlender_Unseen(true, true, true));
	AssertFalse("the other one was caught or waits", TitanSlender_Unseen(true, false, false));
	AssertFalse("this one was caught or waits", TitanSlender_Unseen(false, true, false));
	AssertFalse("neither is in the round", TitanSlender_Unseen(false, false, false));
}

void Test_NoMode()
{
	AssertFalse("no Single Player round", TitanSlender_SinglePlayer());
	AssertFalse("not running", TitanSlender_IsRunning());
	AssertTrue("no round", TitanSlender_Round() == TitanSlender_Invalid);
}
