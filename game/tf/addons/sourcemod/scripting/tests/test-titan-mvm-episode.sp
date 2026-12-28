// Tests of the pure parts of a won Machine Attacks episode (titan-mvm/episode-pure.sp, #1789): when
// an ended episode is a finished mission, and the maps' secret endings. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/episode-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm episode",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/episode-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-episode");
	Tests_Run("Episode_Verdict", Test_Verdict);
	Tests_Run("Episode_Id", Test_Id);
	Tests_Run("Episode_IsSecret", Test_IsSecret);
	Tests_Run("Episode_Why", Test_Why);
	Tests_End();
}

void Test_Verdict()
{
	AssertEq("ended by the map in its only wave", Episode_Verdict(true, false, false, 1, 1), EPISODE_WON);
	AssertEq("ended by the map in the last of ten", Episode_Verdict(true, false, false, 10, 10), EPISODE_WON);
	AssertEq("after a loss", Episode_Verdict(true, true, false, 1, 1), EPISODE_LOST);
	AssertEq("the secret ending", Episode_Verdict(true, false, true, 1, 1), EPISODE_SECRET);
	AssertEq("waves are left", Episode_Verdict(true, false, false, 9, 10), EPISODE_EARLY);
	AssertEq("counted by TF2's own event", Episode_Verdict(false, false, false, 0, 1), EPISODE_NO_RUN);
	AssertEq("no wave started", Episode_Verdict(true, false, false, 0, 1), EPISODE_NO_RUN);
}

void Test_Id()
{
	char id[EPISODE_ID];
	AssertTrue("an episode", Episode_Id("mvm_ma_ep12b1_3_v3", id, sizeof(id)));
	AssertStrEq("an episode", id, "12b1");
	Episode_Id("mvm_ma_ep1_3_v4", id, sizeof(id));
	AssertStrEq("episode 1", id, "1");
	AssertFalse("another map", Episode_Id("mvm_bigrock", id, sizeof(id)));
	AssertStrEq("another map", id, "");
}

void Test_IsSecret()
{
	AssertTrue("episode 1", Episode_IsSecret("1", "trigger_multiple", "secret_multiple", "OnStartTouch"));
	AssertFalse("the normal way in episode 1", Episode_IsSecret("1", "trigger_multiple", "trig_secret_door", "OnStartTouch"));
	AssertFalse("the same name in episode 3", Episode_IsSecret("3", "trigger_multiple", "secret_multiple", "OnStartTouch"));
	AssertTrue("episode 3, no name", Episode_IsSecret("3", "trigger_multiple", "#1657240", "OnStartTouch"));
	AssertTrue("episode 4, no name", Episode_IsSecret("4", "trigger_multiple", "#4374588", "OnStartTouch"));
	AssertTrue("episode 10, no name", Episode_IsSecret("10", "trigger_multiple", "#1314413", "OnTrigger"));
	AssertFalse("another trigger without a name", Episode_IsSecret("3", "trigger_multiple", "#1520576", "OnStartTouch"));
	AssertTrue("episode 12b2", Episode_IsSecret("12b2", "math_counter", "secret_count", "OnHitMax"));
	AssertTrue("episode 14", Episode_IsSecret("14", "trigger_multiple", "secret_skip_trigger", "OnStartTouch"));
	AssertTrue("episode 16b", Episode_IsSecret("16b", "func_button", "secret_button", "OnDamaged"));
	AssertFalse("the button in episode 1 ends nothing", Episode_IsSecret("1", "func_button", "secret_button", "OnDamaged"));
	AssertFalse("another output", Episode_IsSecret("12b2", "math_counter", "secret_count", "OutValue"));
}

void Test_Why()
{
	char why[64];
	Episode_Why(EPISODE_LOST, why, sizeof(why));
	AssertStrEq("lost", why, "the last try was lost");
	Episode_Why(EPISODE_NO_RUN, why, sizeof(why));
	AssertStrEq("no run", why, "no wave was played");
}
