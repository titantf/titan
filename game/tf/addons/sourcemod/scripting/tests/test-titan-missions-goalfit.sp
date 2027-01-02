// Tests of which goal contracts need a certain MvM mission (titan-missions/goal-fit-pure.sp, #4444).
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/mission-left>

#include "harness.sp"
#include "../titan-missions/goal-fit-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-missions goals and missions",
	author = "Titan",
	description = "SourceMod tests of titan-missions/goal-fit-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-missions-goalfit");
	Tests_Run("GoalFit_Needs", Test_Needs);
	Tests_Run("GoalFit_Enough", Test_Enough);
	Tests_Run("GoalFit_Shared", Test_Shared);
	Tests_Run("GoalFit_Why", Test_Why);
	Tests_Run("GoalFit_Story", Test_Story);
	Tests_End();
}

void Test_Needs()
{
	AssertEq("tanks", GoalFit_Needs("destroy_tank", ""), TITAN_LEFT_TANKS);
	AssertEq("tank damage", GoalFit_Needs("damage_tank", "{\"crit\":true}"), TITAN_LEFT_TANK_HEALTH);
	AssertEq("giants", GoalFit_Needs("kill", "{\"target\":{\"kind\":\"robot\",\"giant\":true}}"), TITAN_LEFT_GIANTS);
	AssertEq("giants, with spaces", GoalFit_Needs("kill", "{\"target\": {\"giant\": true, \"kind\": \"robot\"}}"), TITAN_LEFT_GIANTS);
	AssertEq("small robots", GoalFit_Needs("kill", "{\"target\":{\"kind\":\"robot\",\"giant\":false}}"), GOALFIT_ANY);
	AssertEq("Sentry Busters", GoalFit_Needs("kill", "{\"target\":{\"name\":{\"contains\":\"Sentry Buster\"}}}"), TITAN_LEFT_BUSTERS);
	AssertEq("any kill", GoalFit_Needs("kill", ""), GOALFIT_ANY);
	AssertEq("a capture", GoalFit_Needs("capture", ""), GOALFIT_ANY);
}

void Test_Story()
{
	AssertTrue("kills", GoalFit_Story("kill"));
	AssertTrue("a capture", GoalFit_Story("capture"));
	AssertFalse("the bomb carrier", GoalFit_Story("kill_bomb_carrier"));
	AssertFalse("the bomb sent back", GoalFit_Story("reset_bomb"));
	AssertFalse("a Tank", GoalFit_Story("destroy_tank"));
	AssertFalse("a won wave", GoalFit_Story("win_wave"));
	AssertFalse("a Sentry Buster", GoalFit_Story("sentrybuster_detonate"));
}

void Test_Enough()
{
	AssertTrue("just enough", GoalFit_Enough(17, 17));
	AssertFalse("one short", GoalFit_Enough(16, 17));
	AssertFalse("none", GoalFit_Enough(0, 1));
	AssertFalse("not known", GoalFit_Enough(TITAN_LEFT_UNKNOWN, 1));
}

void Test_Shared()
{
	AssertEq("one tank is enough for six", GoalFit_Shared(5, 6), 1);
	AssertEq("just one each", GoalFit_Shared(6, 6), 1);
	AssertEq("one more", GoalFit_Shared(7, 6), 2);
	AssertEq("one player", GoalFit_Shared(3, 1), 3);
	AssertEq("nobody", GoalFit_Shared(3, 0), 3);
	AssertTrue("no rule", GoalFit_NoFilter(""));
	AssertTrue("an empty rule", GoalFit_NoFilter("{}"));
	AssertFalse("a rule", GoalFit_NoFilter("{\"attacker\":{\"class\":\"heavy\"}}"));
}

void Test_Why()
{
	char out[128];
	GoalFit_Why(TITAN_LEFT_GIANTS, 4, 17, out, sizeof(out));
	AssertStrEq("too few", out, "the waves still to come have 4 giants, a full team needs 17");
	GoalFit_Why(TITAN_LEFT_BUSTERS, TITAN_LEFT_UNKNOWN, 8, out, sizeof(out));
	AssertStrEq("not known", out, "the waves of this mission can not be read, so nobody knows its Sentry Busters");
}
