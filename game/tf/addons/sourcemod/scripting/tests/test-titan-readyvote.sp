// Tests of the rules of the MvM /ready vote (include/titan/readyvote.inc, #1439): which votes are
// refused, when everyone is readied up, and that a one-wave vote lasts through lost tries at its
// wave. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/readyvote>

#include "harness.sp"

public Plugin myinfo =
{
	name = "Titan tests: MvM ready vote",
	author = "Titan",
	description = "SourceMod tests of titan/readyvote.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-readyvote");
	Tests_Run("ReadyVote_Refusal", Test_Refusal);
	Tests_Run("ReadyVote_Passed", Test_Passed);
	Tests_Run("ReadyVote_Due", Test_Due);
	Tests_Run("ReadyVote_IsPresent", Test_IsPresent);
	Tests_Run("ReadyVote_CountingDown", Test_CountingDown);
	Tests_Run("ReadyVote_StopsClock (#2097)", Test_StopsClock);
	Tests_Run("ReadyVote_LeaverStopsClock", Test_LeaverStopsClock);
	Tests_Run("ReadyVote_FastDue", Test_FastDue);
	Tests_Run("ReadyVote_AfterWin", Test_AfterWin);
	Tests_Run("ReadyVote_InSetup", Test_InSetup);
	Tests_Run("ReadyVote_Parse", Test_Parse);
	Tests_End();
}

static int Refusal(ReadyMode mode, ReadyMode want, bool setup, bool allReady)
{
	return view_as<int>(ReadyVote_Refusal(mode, want, setup, allReady));
}

void Test_Refusal()
{
	int none = view_as<int>(ReadyRefusal_None);
	int on = view_as<int>(ReadyRefusal_AlreadyOn);
	AssertEq("one wave in setup", Refusal(ReadyMode_Off, ReadyMode_Wave, true, false), none);
	AssertEq("map in setup", Refusal(ReadyMode_Off, ReadyMode_Map, true, false), none);
	AssertEq("one wave during a wave", Refusal(ReadyMode_Off, ReadyMode_Wave, false, false), view_as<int>(ReadyRefusal_NotSetup));
	AssertEq("map during a wave", Refusal(ReadyMode_Off, ReadyMode_Map, false, false), view_as<int>(ReadyRefusal_NotSetup));
	AssertEq("one wave, everyone ready", Refusal(ReadyMode_Off, ReadyMode_Wave, true, true), view_as<int>(ReadyRefusal_AllReady));
	AssertEq("map, everyone ready", Refusal(ReadyMode_Off, ReadyMode_Map, true, true), none);
	AssertEq("one wave twice", Refusal(ReadyMode_Wave, ReadyMode_Wave, true, false), on);
	AssertEq("one wave to map", Refusal(ReadyMode_Wave, ReadyMode_Map, true, false), none);
	AssertEq("map to one wave", Refusal(ReadyMode_Map, ReadyMode_Wave, true, false), on);
	AssertEq("off during a wave", Refusal(ReadyMode_Map, ReadyMode_Off, false, false), none);
	AssertEq("off while off", Refusal(ReadyMode_Off, ReadyMode_Off, true, false), view_as<int>(ReadyRefusal_AlreadyOff));
}

void Test_Passed()
{
	AssertTrue("the only vote", ReadyVote_Passed(1, 1));
	AssertTrue("2 of 3", ReadyVote_Passed(2, 3));
	AssertFalse("a tie", ReadyVote_Passed(2, 4));
	AssertFalse("nobody voted", ReadyVote_Passed(0, 0));
}

void Test_Due()
{
	AssertTrue("after a win", ReadyVote_Due(ReadyMode_Map, 1.0, false, 3));
	AssertFalse("after a loss, too early", ReadyVote_Due(ReadyMode_Map, 1.0, true, 3));
	AssertTrue("after a loss, map", ReadyVote_Due(ReadyMode_Map, 3.0, true, 3));
	AssertTrue("after a loss, one wave", ReadyVote_Due(ReadyMode_Wave, 3.0, true, 1));
	AssertFalse("everyone AFK", ReadyVote_Due(ReadyMode_Map, 60.0, true, 0));
	AssertFalse("off", ReadyVote_Due(ReadyMode_Off, 60.0, true, 3));
}

void Test_IsPresent()
{
	AssertTrue("active", ReadyVote_IsPresent(false, false, false));
	AssertTrue("AFK, readied up by hand", ReadyVote_IsPresent(true, true, false));
	AssertFalse("AFK, readied up by the plugin", ReadyVote_IsPresent(true, true, true));
	AssertFalse("AFK, not ready", ReadyVote_IsPresent(true, false, false));
}

void Test_CountingDown()
{
	AssertTrue("10 seconds", ReadyVote_CountingDown(10.0));
	AssertFalse("TF2's long clock", ReadyVote_CountingDown(149.0));
	AssertFalse("no clock", ReadyVote_CountingDown(-20.0));
}

void Test_StopsClock()
{
	AssertTrue("only AFK defenders in the last seconds", ReadyVote_StopsClock(1, 0, 9.0));
	AssertTrue("only AFK defenders on the long clock", ReadyVote_StopsClock(2, 0, 120.0));
	AssertFalse("someone is there", ReadyVote_StopsClock(2, 1, 9.0));
	AssertFalse("no clock", ReadyVote_StopsClock(1, 0, -1.0));
	AssertFalse("nobody on the server", ReadyVote_StopsClock(0, 0, 9.0));
}

void Test_LeaverStopsClock()
{
	AssertTrue("the only ready player left", ReadyVote_LeaverStopsClock(0, 640.0));
	AssertFalse("another one is ready", ReadyVote_LeaverStopsClock(1, 640.0));
	AssertFalse("no clock", ReadyVote_LeaverStopsClock(0, -1.0));
}

static int FastDue(bool fast, int active, bool firstWave, float due, float now)
{
	return RoundToNearest(ReadyVote_FastDue(fast, active, firstWave, due, now));
}

void Test_FastDue()
{
	AssertEq("the first wave", FastDue(true, 1, true, 0.0, 100.0), 130);
	AssertEq("a later wave", FastDue(true, 3, false, 0.0, 100.0), 110);
	AssertEq("it goes on counting", FastDue(true, 3, true, 130.0, 125.0), 130);
	AssertEq("off", FastDue(false, 3, true, 0.0, 100.0), 0);
	AssertEq("voted off while it counts", FastDue(false, 3, true, 130.0, 125.0), 0);
	AssertEq("voted on late in the setup", FastDue(true, 3, true, 0.0, 400.0), 430);
	AssertEq("nobody is there", FastDue(true, 0, true, 0.0, 100.0), 0);
	AssertEq("everyone went AFK", FastDue(true, 0, false, 110.0, 105.0), 0);
}

void Test_AfterWin()
{
	int off = view_as<int>(ReadyMode_Off);
	AssertEq("its wave", view_as<int>(ReadyVote_AfterWin(ReadyMode_Wave, 3, 3)), off);
	AssertEq("an earlier wave", view_as<int>(ReadyVote_AfterWin(ReadyMode_Wave, 2, 3)), view_as<int>(ReadyMode_Wave));
	AssertEq("map stays", view_as<int>(ReadyVote_AfterWin(ReadyMode_Map, 3, 3)), view_as<int>(ReadyMode_Map));
}

void Test_InSetup()
{
	int off = view_as<int>(ReadyMode_Off);
	AssertEq("the retry", view_as<int>(ReadyVote_InSetup(ReadyMode_Wave, true, 3, 3)), view_as<int>(ReadyMode_Wave));
	AssertEq("jumped past it", view_as<int>(ReadyVote_InSetup(ReadyMode_Wave, true, 5, 3)), off);
	AssertEq("mission restarted", view_as<int>(ReadyVote_InSetup(ReadyMode_Wave, true, 1, 3)), off);
	AssertEq("another mission", view_as<int>(ReadyVote_InSetup(ReadyMode_Wave, false, 1, 3)), off);
	AssertEq("map, another mission", view_as<int>(ReadyVote_InSetup(ReadyMode_Map, false, 1, 3)), view_as<int>(ReadyMode_Map));
}

void Test_Parse()
{
	ReadyMode mode = ReadyMode_Off;
	AssertTrue("map", ReadyVote_Parse("map", mode));
	AssertEq("is map", view_as<int>(mode), view_as<int>(ReadyMode_Map));
	AssertTrue("wave", ReadyVote_Parse("WAVE", mode));
	AssertEq("is wave", view_as<int>(mode), view_as<int>(ReadyMode_Wave));
	AssertTrue("off", ReadyVote_Parse("off", mode));
	AssertEq("is off", view_as<int>(mode), view_as<int>(ReadyMode_Off));
	AssertFalse("anything else", ReadyVote_Parse("now", mode));
}
