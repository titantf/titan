// Tests of titan-server/join-pure.sp: when a joining player gets the team of their party (#4954).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-server/pure.sp"
#include "../titan-server/join-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server party team",
	author = "Titan",
	description = "SourceMod tests of the party rule in titan-server/join-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server-party");
	Tests_Run("Join_StaysInLimit counts as TF2 does", Test_Limit);
	Tests_Run("Join_PartyTeam goes with the party", Test_Together);
	Tests_Run("Join_PartyTeam leaves full sides alone", Test_TooBig);
	Tests_Run("Join_PartyTeam without one team of the party", Test_NoTeam);
	Tests_Run("Join_PartyTeam counts bots too", Test_Bots);
	Tests_End();
}

/** Without bots. */
int Pick(int partyRed, int partyBlue, int red, int blue, int limit)
{
	return Join_PartyTeam(partyRed, partyBlue, red, blue, red, blue, limit);
}

void Test_Limit()
{
	AssertTrue("even teams, limit 1", Join_StaysInLimit(JOIN_TEAM_RED, 5, 5, 1));
	AssertFalse("one more already, limit 1", Join_StaysInLimit(JOIN_TEAM_RED, 6, 5, 1));
	AssertTrue("the smaller side", Join_StaysInLimit(JOIN_TEAM_BLUE, 6, 5, 1));
	AssertTrue("one more already, limit 2", Join_StaysInLimit(JOIN_TEAM_BLUE, 5, 6, 2));
	AssertFalse("two more already, limit 2", Join_StaysInLimit(JOIN_TEAM_BLUE, 5, 7, 2));
	AssertTrue("no limit", Join_StaysInLimit(JOIN_TEAM_RED, 12, 0, 0));
}

void Test_Together()
{
	AssertEq("even teams, party on RED", Pick(1, 0, 5, 5, 1), JOIN_TEAM_RED);
	AssertEq("even teams, party on BLU", Pick(0, 1, 5, 5, 1), JOIN_TEAM_BLUE);
	AssertEq("party on the smaller side", Pick(0, 2, 6, 5, 1), JOIN_TEAM_BLUE);
	AssertEq("most of the party", Pick(1, 2, 5, 5, 1), JOIN_TEAM_BLUE);
	AssertEq("no limit", Pick(1, 0, 8, 2, 0), JOIN_TEAM_RED);
}

void Test_TooBig()
{
	AssertEq("RED has one more, limit 1", Pick(1, 0, 6, 5, 1), 0);
	AssertEq("BLU has one more, limit 1", Pick(0, 3, 5, 6, 1), 0);
	AssertEq("two alone on a server, limit 1", Pick(1, 0, 1, 0, 1), 0);
	AssertEq("two alone on a server, limit 2", Pick(1, 0, 1, 0, 2), JOIN_TEAM_RED);
}

void Test_NoTeam()
{
	AssertEq("no party here", Pick(0, 0, 5, 5, 1), 0);
	AssertEq("no party here, no limit", Pick(0, 0, 5, 3, 0), 0);
	AssertEq("as many on both sides", Pick(1, 1, 5, 5, 1), 0);
}

void Test_Bots()
{
	AssertEq("bots make RED too big", Join_PartyTeam(1, 0, 3, 3, 6, 5, 1), 0);
	AssertEq("bots do not hide uneven players", Join_PartyTeam(1, 0, 4, 3, 5, 5, 1), 0);
	AssertEq("even with and without bots", Join_PartyTeam(1, 0, 3, 3, 6, 6, 1), JOIN_TEAM_RED);
}
