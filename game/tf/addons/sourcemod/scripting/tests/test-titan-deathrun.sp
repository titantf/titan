// Tests of the rules and texts of the Deathrun run timer (titan-deathrun/pure.sp, #4164): who gets a run, what
// ends it, one time per round, the areas with a body that moves, jumps and is teleported, a round without
// Death, a free run, the weapon groups, a tie, another map and a website that does not answer.
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/run-times>

#include "harness.sp"
#include "../titan-deathrun/pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-deathrun",
	author = "Titan",
	description = "SourceMod tests of titan-deathrun/pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

#define SHOW_BOTH (TIMER_SHOW_PR | TIMER_SHOW_WR)

static const float s_flFrame = 0.015;

public void OnPluginStart()
{
	Tests_Begin("titan-deathrun");
	Tests_Run("who starts", Test_Start);
	Tests_Run("death and respawn", Test_Ends);
	Tests_Run("one time per round", Test_Once);
	Tests_Run("another map", Test_MapChange);
	Tests_Run("the website is away", Test_NoAreas);
	Tests_Run("free run and no Death", Test_Free);
	Tests_Run("weapon groups", Test_Groups);
	Tests_Run("Dr_BoxOf", Test_Box);
	Tests_Run("Dr_Reached: on foot", Test_OnFoot);
	Tests_Run("Dr_Reached: teleports", Test_Teleport);
	Tests_Run("Dr_EndText", Test_EndText);
	Tests_Run("Dr_CenterText", Test_Center);
	Tests_Run("Dr_PanelText", Test_Panel);
	Tests_Run("Dr_ResultText", Test_Result);
	Tests_Run("Dr_RecordText", Test_Record);
	Tests_Run("Dr_IsMapName", Test_MapName);
	Tests_End();
}

/** A run that goes on. */
static void Running(DrRun run)
{
	AssertTrue("the run starts", Dr_Start(run, true, false, true, true));
	AssertEq("the clock runs", run.state, DR_RUNNING);
}

void Test_Start()
{
	DrRun run;
	AssertFalse("dead", Dr_Start(run, false, false, true, true));
	AssertEq("dead has no run", run.state, DR_NONE);
	AssertFalse("AFK", Dr_Start(run, true, true, true, true));
	AssertFalse("outside the start", Dr_Start(run, true, false, true, false));
	AssertEq("outside has no run", run.state, DR_NONE);
	Running(run);
}

void Test_Ends()
{
	for (int reason = DR_END_DEATH; reason <= DR_END_ROUND; reason++)
	{
		DrRun run;
		Running(run);
		AssertTrue("ends", Dr_End(run, reason));
		AssertEq("without a time", run.state, DR_OUT);
		AssertEq("the reason", run.reason, reason);
		AssertFalse("no finish after it", Dr_Finish(run, 60000, 0, false));
		AssertEq("still without a time", run.ms, 0);
		AssertFalse("ends once", Dr_End(run, DR_END_CHEAT));
		AssertEq("the first reason stays", run.reason, reason);
	}
}

void Test_Once()
{
	DrRun run;
	Running(run);
	AssertFalse("less than a second", Dr_Finish(run, DR_MIN_MS - 1, 0, false));
	AssertTrue("finished", Dr_Finish(run, 62345, 66595, false));
	AssertEq("done", run.state, DR_DONE);
	AssertFalse("the finish again", Dr_Finish(run, 63000, 62345, false));
	AssertEq("the first time stays", run.ms, 62345);
	AssertEq("against the best before it", run.best, 66595);
	AssertFalse("dies after the finish", Dr_End(run, DR_END_DEATH));
	AssertEq("still done", run.state, DR_DONE);
}

void Test_MapChange()
{
	DrRun run;
	Running(run);
	AssertTrue("finished as a free run", Dr_Finish(run, 62345, 66595, true));
	Running(run);
	AssertEq("no time of the last map", run.ms, 0);
	AssertEq("no best of the last map", run.best, 0);
	AssertFalse("no free run of the last map", run.free);
	AssertFalse("dead on the new map", Dr_Start(run, false, false, true, true));
	AssertEq("no run left", run.state, DR_NONE);
}

void Test_NoAreas()
{
	DrRun run;
	int none[6];
	float at[3];
	AssertTrue("the clock runs without areas", Dr_Start(run, true, false, false, false));
	AssertFalse("no box is no finish", Dr_BoxHolds(none, at));
	AssertFalse("not on the way", Dr_BoxOnWay(none, at, at));
}

void Test_Free()
{
	AssertFalse("a player is Death", Dr_IsFree(false, 1, 0, false));
	AssertTrue("nobody or a bot is Death", Dr_IsFree(false, 0, 0, false));
	AssertTrue("Death is AFK", Dr_IsFree(false, 0, 1, false));
	AssertFalse("one of two is AFK", Dr_IsFree(false, 1, 1, false));
	AssertFalse("the runners killed Death", Dr_IsFree(false, 0, 0, true));
	AssertTrue("one killed, the other AFK", Dr_IsFree(false, 0, 1, true));
	AssertTrue("!freerun", Dr_IsFree(true, 1, 0, false));
	AssertTrue("!freerun, then killed", Dr_IsFree(true, 0, 0, true));
}

static void Group_Is(bool x1000, bool x10, int group, const char[] id, const char[] kind, const char[] free)
{
	char out[24];
	AssertEq(id, Dr_Group(x1000, x10), group);
	Dr_GroupId(group, out, sizeof(out));
	AssertStrEq("id", out, id);
	Dr_KindText(group, false, out, sizeof(out));
	AssertStrEq("normal run", out, kind);
	Dr_KindText(group, true, out, sizeof(out));
	AssertStrEq("free run", out, free);
}

void Test_Groups()
{
	Group_Is(false, false, DR_GROUP_NORMAL, "normal", "", "free run");
	Group_Is(false, true, DR_GROUP_X10, "x10", "x10", "x10, free run");
	Group_Is(true, false, DR_GROUP_X1000, "x1000", "x1000", "x1000, free run");
	Group_Is(true, true, DR_GROUP_X1000, "x1000", "x1000", "x1000, free run");
}

void Test_Box()
{
	int box[6];
	float a[3] = { 100.5, -20.0, 64.0 }, b[3] = { -30.2, 40.0, 64.0 };
	AssertTrue("corners in any order", Dr_BoxOf(a, b, box));
	AssertEq("low x", box[0], -31);
	AssertEq("low y", box[1], -20);
	AssertEq("high x", box[3], 101);
	AssertEq("high y", box[4], 40);
	AssertEq("a flat one gets a height", box[5], 64 + DR_AREA_TALL);
	AssertFalse("the same place twice", Dr_BoxOf(b, b, box) && box[3] == box[0]);
	b[0] = 9000.0;
	AssertFalse("too long", Dr_BoxOf(a, b, box));
}

/** A finish of 100 units on each side. */
static const int s_iFinish[6] = { 1000, 0, 0, 1100, 100, 100 };

static bool Reached(float x, float y, float z, float toX, float toY, float toZ, float speed = 0.0)
{
	float last[3], now[3], velocity[3];
	last[0] = x;
	last[1] = y;
	last[2] = z;
	now[0] = toX;
	now[1] = toY;
	now[2] = toZ;
	velocity[0] = speed;
	return Dr_Reached(s_iFinish, last, velocity, now, s_flFrame);
}

void Test_OnFoot()
{
	AssertTrue("inside", Reached(1050.0, 50.0, 0.0, 1050.0, 50.0, 0.0));
	AssertTrue("the side of the body touches", Reached(970.0, 50.0, 0.0, 977.0, 50.0, 0.0));
	AssertFalse("one step before", Reached(960.0, 50.0, 0.0, 970.0, 50.0, 0.0));
	AssertTrue("the head touches from below", Reached(1050.0, 50.0, -90.0, 1050.0, 50.0, -80.0));
	AssertFalse("on top of it", Reached(1050.0, 50.0, 110.0, 1050.0, 50.0, 101.0));
	AssertTrue("through it in one frame", Reached(900.0, 50.0, 0.0, 1200.0, 50.0, 0.0));
	AssertFalse("past its side", Reached(900.0, 200.0, 0.0, 1200.0, 200.0, 0.0));
	AssertFalse("across a corner", Reached(900.0, 100.0, 0.0, 1000.0, 200.0, 0.0));
}

void Test_Teleport()
{
	AssertFalse("a teleport over the finish", Reached(100.0, 50.0, 0.0, 3000.0, 50.0, 0.0));
	AssertTrue("a teleport into it", Reached(-5000.0, 0.0, 0.0, 1050.0, 50.0, 0.0));
	AssertTrue("the finish is the teleport", Reached(970.0, 50.0, 0.0, -5000.0, 0.0, 0.0, 400.0));
	AssertFalse("a teleport far before it", Reached(900.0, 50.0, 0.0, -5000.0, 0.0, 0.0, 400.0));
	AssertFalse("running away from it", Reached(970.0, 50.0, 0.0, -5000.0, 0.0, 0.0, -400.0));
}

static void End_Is(int reason, bool told, const char[] want)
{
	char out[48];
	Dr_EndText(reason, out, sizeof(out));
	AssertStrEq("why", out, want);
	AssertEq(want, Dr_EndTold(reason), told);
}

void Test_EndText()
{
	End_Is(DR_END_NONE, false, "");
	End_Is(DR_END_DEATH, false, "you died");
	End_Is(DR_END_RESPAWN, true, "you were respawned");
	End_Is(DR_END_TEAM, false, "you changed team");
	End_Is(DR_END_AFK, true, "you were AFK");
	End_Is(DR_END_NOCLIP, true, "noclip was used");
	End_Is(DR_END_TELEPORT, true, "you were teleported");
	End_Is(DR_END_CHEAT, true, "a staff command changed the round");
	End_Is(DR_END_WEAPONS, true, "the weapons changed");
	End_Is(DR_END_LEFT, false, "you left");
	End_Is(DR_END_ROUND, false, "the round ended");
	End_Is(DR_END_ROUND + 1, true, "");
}

static void Center_Is(const char[] label, int state, int best, bool free, const char[] want)
{
	char out[160];
	Dr_CenterText(state, 62345, best, free, out, sizeof(out));
	AssertStrEq(label, out, want);
}

void Test_Center()
{
	Center_Is("running", DR_RUNNING, 66595, false, "1:02.345\n[Deathrun]");
	Center_Is("a free run", DR_RUNNING, 0, true, "1:02.345\n[Free run]");
	Center_Is("faster", DR_DONE, 66595, false, "1:02.345\n[Finished, 0:04.250 faster]");
	Center_Is("slower", DR_DONE, 61345, false, "1:02.345\n[Finished, 0:01.000 slower]");
	Center_Is("a tie", DR_DONE, 62345, false, "1:02.345\n[Finished, same time]");
	Center_Is("the first", DR_DONE, 0, true, "1:02.345\n[Finished, first time]");
}

static void Panel_Is(const char[] label, int show, int group, bool free, int best, int record, bool counting, const char[] want)
{
	char out[256];
	Dr_PanelText(show, group, free, best, record, "Medic", 60000, counting, out, sizeof(out));
	AssertStrEq(label, out, want);
}

void Test_Panel()
{
	Panel_Is("running", SHOW_BOTH, DR_GROUP_X1000, false, 66595, 58100, true,
		"Deathrun (x1000)\nPR  1:06.595 (-0:06.595)\nWR  0:58.100 (+0:01.900)  Medic\n \n");
	Panel_Is("before the round", SHOW_BOTH, DR_GROUP_NORMAL, false, 66595, 58100, false,
		"Deathrun\nPR  1:06.595\nWR  0:58.100  Medic\n \n");
	Panel_Is("a free run without times", SHOW_BOTH, DR_GROUP_X10, true, 0, 0, true,
		"Deathrun (x10, free run)\nPR  none yet\nWR  none yet\n \n");
	Panel_Is("only PR", TIMER_SHOW_PR, DR_GROUP_NORMAL, false, 66595, 58100, false, "Deathrun\nPR  1:06.595\n \n");
	Panel_Is("only WR", TIMER_SHOW_WR, DR_GROUP_NORMAL, false, 66595, 58100, false, "Deathrun\nWR  0:58.100  Medic\n \n");
	Panel_Is("both off", TIMER_SHOW_STARS, DR_GROUP_NORMAL, false, 66595, 58100, false, "");
}

static void Result_Is(const char[] label, int before, bool personal, int rank, int players, const char[] want)
{
	char out[192];
	Dr_ResultText(62345, before, personal, rank, players, out, sizeof(out));
	AssertStrEq(label, out, want);
}

void Test_Result()
{
	Result_Is("the first", 0, true, 3, 12, "1:02.345, your first time here. Place 3 of 12.");
	Result_Is("a PR", 66595, true, 1, 12, "1:02.345, a new PR, 0:04.250 faster. Place 1 of 12.");
	Result_Is("slower", 61345, false, 2, 12, "1:02.345, 0:01.000 slower. Your best is place 2 of 12.");
	Result_Is("a tie", 62345, false, 2, 12, "1:02.345, same time. Your best is place 2 of 12.");
	Result_Is("no place", 0, true, 0, 0, "1:02.345, your first time here.");
}

static void Record_Is(const char[] label, const char[] kind, int before, const char[] want)
{
	char out[192];
	Dr_RecordText("dr_x", kind, 62345, before, "Ann", out, sizeof(out));
	AssertStrEq(label, out, want);
}

void Test_Record()
{
	Record_Is("the first", "", 0, "has the first record of dr_x: 1:02.345.");
	Record_Is("faster", "x1000", 63345, "has the new record of dr_x (x1000): 1:02.345, 0:01.000 faster than Ann.");
}

void Test_MapName()
{
	AssertTrue("a map", Dr_IsMapName("dr_4halls_v1.2-b"));
	AssertFalse("empty", Dr_IsMapName(""));
	AssertFalse("a path", Dr_IsMapName("../x"));
	AssertFalse("a space", Dr_IsMapName("dr x"));
}
