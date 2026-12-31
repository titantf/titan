// Tests of the minutes of `play_time` (titan-law/playtime_pure.sp): a minute is 60 counted seconds of one player, and in
// the zombie modes of one side (titantf/titan#5206).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-law/playtime_pure.sp"

#define RED 2
#define BLU 3

int g_iOwner[PLAYTIME_POTS];
int g_iSeconds[PLAYTIME_POTS];

public Plugin myinfo =
{
	name = "Titan tests: play time",
	author = "Titan",
	description = "SourceMod tests of titan-law/playtime_pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-law-playtime");
	Tests_Run("a minute", Test_Minute);
	Tests_Run("a human who turns", Test_Turns);
	Tests_Run("other modes", Test_Other);
	Tests_End();
}

/** The minutes that `seconds` of one player complete. */
static int Play(int userid, int seconds, bool zombies, bool alive, int team)
{
	int minutes = 0;
	int pot = Playtime_Pot(zombies, alive, team);
	for (int i = 0; i < seconds; i++)
	{
		minutes += Playtime_Step(userid, g_iOwner[pot], g_iSeconds[pot]) ? 1 : 0;
	}
	return minutes;
}

void Test_Minute()
{
	AssertEq("59 seconds", Play(1, 59, false, true, RED), 0);
	AssertEq("the 60th", Play(1, 1, false, true, RED), 1);
	AssertEq("another 59", Play(1, 59, false, true, RED), 0);
	AssertEq("a new player starts again", Play(2, 59, false, true, RED), 0);
	AssertEq("and has a minute too", Play(2, 1, false, true, RED), 1);
}

void Test_Turns()
{
	AssertEq("59 seconds as a zombie", Play(3, 59, true, true, RED), 0);
	AssertEq("one second as a human is no minute", Play(3, 1, true, true, BLU), 0);
	AssertEq("dead", Play(3, 58, true, false, BLU), 0);
	AssertEq("59 as a human", Play(3, 58, true, true, BLU), 0);
	AssertEq("a full minute as a human", Play(3, 1, true, true, BLU), 1);
	AssertEq("the zombie's minute went on", Play(3, 1, true, true, RED), 1);
}

void Test_Other()
{
	AssertEq("30 seconds on RED", Play(4, 30, false, true, RED), 0);
	AssertEq("and 30 dead on BLU", Play(4, 30, false, false, BLU), 1);
}
