// Tests of the pure part of the stall watch (titan-mvm/stall-pure.sp, #411): when a wave counter at 0
// is a fault, and when the map only waits for a player to choose a class.
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/stall-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm stall",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/stall-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-stall");
	Tests_Run("ready to play: a team and a class", Test_Ready);
	Tests_Run("nobody with a class: the counter may stay at 0", Test_NoClass);
	Tests_Run("a player with a class: the time at 0 counts", Test_Counts);
	Tests_Run("the time starts again after a break", Test_Again);
	Tests_End();
}

void Test_Ready()
{
	AssertTrue("RED Scout", Stall_ReadyToPlay(2, 1));
	AssertTrue("BLU Engineer", Stall_ReadyToPlay(3, 9));
	AssertFalse("on RED, class menu open", Stall_ReadyToPlay(2, 0));
	AssertFalse("spectator who had a class", Stall_ReadyToPlay(1, 3));
	AssertFalse("no team yet", Stall_ReadyToPlay(0, 0));
}

void Test_NoClass()
{
	float since = -1.0;
	for (float now = 15.0; now <= 600.0; now += 15.0)
	{
		since = Stall_ZeroSince(since, now, 0, 0);
	}
	AssertTrue("no clock", since < 0.0);
}

void Test_Counts()
{
	float since = -1.0;
	for (float now = 15.0; now <= 195.0; now += 15.0)
	{
		since = Stall_ZeroSince(since, now, 0, 1);
	}
	AssertTrue("at 0 since the first look", since == 15.0);
}

void Test_Again()
{
	AssertTrue("the mission is read", Stall_ZeroSince(15.0, 30.0, 1, 1) < 0.0);
	AssertTrue("the only ready player left", Stall_ZeroSince(15.0, 30.0, 0, 0) < 0.0);
	AssertTrue("a new one starts at now", Stall_ZeroSince(-1.0, 45.0, 0, 1) == 45.0);
}
