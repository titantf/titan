// Tests of the pure rules of titan-mvm's Machine Attacks guide (titan-mvm/guide-pure.sp, #1603):
// which help a stuck team gets when, what counts as progress, and which entity output a guide file
// names. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/guide-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm guide",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/guide-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-guide");
	Tests_Run("Guide_Stage", Test_Stage);
	Tests_Run("Guide_Stage for new players", Test_StageNew);
	Tests_Run("Guide_Closer", Test_Closer);
	Tests_Run("Guide_FightCounts", Test_Fight);
	Tests_Run("Guide_Split", Test_Split);
	Tests_Run("Guide_Same", Test_Same);
	Tests_Run("Guide_InList", Test_InList);
	Tests_End();
}

int Stage(float stuck, float factor = 1.0)
{
	return Guide_Stage(stuck, factor, 45.0, 90.0, 180.0, 120.0);
}

void Test_Stage()
{
	AssertEq("quiet at 44 s", Stage(44.0), GUIDE_QUIET);
	AssertEq("chat at 45 s", Stage(45.0), GUIDE_CHAT);
	AssertEq("still chat at 89 s", Stage(89.0), GUIDE_CHAT);
	AssertEq("marker at 90 s", Stage(90.0), GUIDE_MARK);
	AssertEq("more at 180 s", Stage(180.0), GUIDE_MORE);
	AssertEq("nothing new at 299 s", Stage(299.0), GUIDE_MORE);
	AssertEq("again at 300 s", Stage(300.0), GUIDE_MORE + 1);
	AssertEq("again at 420 s", Stage(420.0), GUIDE_MORE + 2);
	AssertEq("no repeat set", Guide_Stage(900.0, 1.0, 45.0, 90.0, 180.0, 0.0), GUIDE_MORE);
}

void Test_StageNew()
{
	AssertEq("chat at 27 s", Stage(27.5, 0.6), GUIDE_CHAT);
	AssertEq("marker at 54 s", Stage(54.5, 0.6), GUIDE_MARK);
	AssertEq("more at 108 s", Stage(108.5, 0.6), GUIDE_MORE);
	AssertEq("repeats are never closer", Stage(227.0, 0.6), GUIDE_MORE);
}

void Test_Closer()
{
	AssertTrue("the first look counts", Guide_Closer(-1.0, 3000.0, 200.0));
	AssertTrue("200 units nearer", Guide_Closer(3000.0, 2800.0, 200.0));
	AssertFalse("100 units nearer", Guide_Closer(3000.0, 2900.0, 200.0));
	AssertFalse("further away", Guide_Closer(3000.0, 3500.0, 200.0));
}

void Test_Fight()
{
	AssertTrue("a robot killed early", Guide_FightCounts(30.0, 120.0));
	AssertFalse("only robots for 2 minutes", Guide_FightCounts(120.0, 120.0));
	AssertFalse("never with 0", Guide_FightCounts(0.0, 0.0));
}

void Test_Split()
{
	char cls[64], name[96], output[64];
	int id;
	AssertTrue("a full one", Guide_Split("math_counter:counter_bosskiller#96336.OnHitMax", cls, sizeof(cls), name, sizeof(name), id, output, sizeof(output)));
	AssertStrEq("class", cls, "math_counter");
	AssertStrEq("name", name, "counter_bosskiller");
	AssertEq("id", id, 96336);
	AssertStrEq("output", output, "OnHitMax");
	AssertTrue("no name", Guide_Split("func_breakable:#95509.OnBreak", cls, sizeof(cls), name, sizeof(name), id, output, sizeof(output)));
	AssertStrEq("empty name", name, "");
	AssertEq("id without a name", id, 95509);
	AssertFalse("a wave event", Guide_Split("wave_start", cls, sizeof(cls), name, sizeof(name), id, output, sizeof(output)));
	AssertFalse("no output", Guide_Split("func_breakable:#95509.", cls, sizeof(cls), name, sizeof(name), id, output, sizeof(output)));
	AssertFalse("neither name nor id", Guide_Split("func_breakable:.OnBreak", cls, sizeof(cls), name, sizeof(name), id, output, sizeof(output)));
}

void Test_Same()
{
	AssertTrue("same id, no name in the file", Guide_Same("func_breakable:#95509.OnBreak", "func_breakable:door#95509.OnBreak"));
	AssertFalse("another id", Guide_Same("func_breakable:door#95509.OnBreak", "func_breakable:door#95510.OnBreak"));
	AssertFalse("another output", Guide_Same("func_breakable:#95509.OnBreak", "func_breakable:#95509.OnHealthChanged"));
	AssertTrue("by name", Guide_Same("logic_relay:rl_go.OnTrigger", "logic_relay:rl_go#12.OnTrigger"));
	AssertTrue("a wave event", Guide_Same("wave_complete", "wave_complete"));
	AssertFalse("another wave event", Guide_Same("wave_complete", "wave_start"));
}

void Test_InList()
{
	AssertTrue("the second of two", Guide_InList("wave_complete|logic_relay:a#1.OnTrigger", "logic_relay:a#1.OnTrigger"));
	AssertFalse("not in it", Guide_InList("wave_complete|logic_relay:a#1.OnTrigger", "logic_relay:b#2.OnTrigger"));
	AssertFalse("an empty list", Guide_InList("", "wave_start"));
}
