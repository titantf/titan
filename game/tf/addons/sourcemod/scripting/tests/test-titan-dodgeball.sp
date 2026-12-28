// Tests of titan-dodgeball's pure logic (titan-dodgeball/pure.sp): who and what counts for the skill rating (#3248, #3899).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-dodgeball/pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-dodgeball",
	author = "Titan",
	description = "SourceMod tests of titan-dodgeball/pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-dodgeball");
	Tests_Run("nobody", Test_Nobody);
	Tests_Run("spectators don't count", Test_Spectators);
	Tests_Run("uneven teams", Test_Uneven);
	Tests_Run("bots don't count", Test_Bots);
	Tests_Run("only rockets count", Test_Rockets);
	Tests_Run("the sender left", Test_SenderLeft);
	Tests_Run("the rating line", Test_SrLine);
	Tests_End();
}

void Test_Nobody()
{
	bool human[4];
	int team[4];
	AssertEq("an empty server", Db_CountPlayers(human, team, sizeof(team)), 0);
	AssertFalse("isn't rated", Db_IsRated(0));
}

void Test_Spectators()
{
	bool human[6] = { true, true, true, true, true, false };
	int team[6] = { 2, 3, 1, 1, 0, 0 };
	int players = Db_CountPlayers(human, team, sizeof(team));
	AssertEq("two play, two watch, one picks a team", players, 2);
	AssertFalse("isn't rated", Db_IsRated(players));
	team[2] = 2;
	team[3] = 3;
	players = Db_CountPlayers(human, team, sizeof(team));
	AssertEq("both watchers joined", players, 4);
	AssertTrue("is rated", Db_IsRated(players));
}

void Test_Uneven()
{
	bool human[4] = { true, true, true, true };
	int team[4] = { 2, 3, 3, 3 };
	AssertEq("one against three", Db_CountPlayers(human, team, sizeof(team)), 4);
	team[0] = 1;
	AssertFalse("the one left the team", Db_IsRated(Db_CountPlayers(human, team, sizeof(team))));
}

void Test_Bots()
{
	bool human[5] = { true, true, true, false, false };
	int team[5] = { 2, 3, 2, 3, 3 };
	int players = Db_CountPlayers(human, team, sizeof(team));
	AssertEq("three humans and two bots", players, 3);
	AssertFalse("isn't rated", Db_IsRated(players));
}

void Test_Rockets()
{
	AssertTrue("a rocket", Db_IsRocket("tf_projectile_rocket"));
	AssertTrue("a sentry rocket", Db_IsRocket("tf_projectile_sentryrocket"));
	AssertFalse("the bomb of a Nuke", Db_IsRocket("tf_generic_bomb"));
	AssertFalse("a Thanos Snap", Db_IsRocket("player"));
	AssertFalse("nothing", Db_IsRocket(""));
}

void Test_SenderLeft()
{
	AssertTrue("sent back by somebody who left", Db_SenderLeft(false, 1));
	AssertFalse("sent back by somebody who is here", Db_SenderLeft(true, 3));
	AssertFalse("a spawn rocket has no sender", Db_SenderLeft(false, 0));
}

void Test_SrLine()
{
	char line[32];
	Db_SrLine(line, sizeof(line), 1600, 1624);
	AssertStrEq("a kill", line, "+24 (1624 SR)");
	Db_SrLine(line, sizeof(line), 1600, 1592);
	AssertStrEq("a death", line, "-8 (1592 SR)");
	Db_SrLine(line, sizeof(line), 5, 0);
	AssertStrEq("only 5 to lose", line, "-5 (0 SR)");
	Db_SrLine(line, sizeof(line), 0, 0);
	AssertStrEq("nothing to lose", line, "0 SR");
	Db_SrLine(line, sizeof(line), 4990, 5000);
	AssertStrEq("up to the maximum", line, "+10 (5000 SR)");
}
