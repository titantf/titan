// Tests of the length of the stock map vote on a boosted server (titan-server/nominations_pure.sp,
// #6311): the level's maps come on top of the server's own number once. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-server/nominations_pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server nominations",
	author = "Titan",
	description = "SourceMod tests of titan-server/nominations_pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server-nominations");
	Tests_Run("Nominations_Base", Test_Base);
	Tests_End();
}

void Test_Base()
{
	AssertEq("not changed yet", Nominations_Base(6, 0, 0), 6);
	AssertEq("our own value is not counted twice", Nominations_Base(7, 7, 6), 6);
	AssertEq("the config ran again", Nominations_Base(6, 7, 6), 6);
	AssertEq("staff set another value", Nominations_Base(4, 7, 6), 4);
}
