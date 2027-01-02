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
	Tests_Run("Guide_NextAsk", Test_NextAsk);
	Tests_Run("Guide_SpotParse", Test_SpotParse);
	Tests_Run("Guide_SpotsOpen", Test_SpotsOpen);
	Tests_Run("Guide_AliveKind", Test_AliveKind);
	Tests_Run("Guide_LiveSlots", Test_LiveSlots);
	Tests_Run("Guide_StillLives", Test_StillLives);
	Tests_Run("Guide_NameStart", Test_NameStart);
	Tests_Run("Guide_CountsAgain", Test_CountsAgain);
	Tests_Run("Guide_LineDistance", Test_LineDistance);
	Tests_Run("Guide_Climb", Test_Climb);
	Tests_Run("Guide_Closer", Test_Closer);
	Tests_Run("Guide_FightCounts", Test_Fight);
	Tests_Run("Guide_SameWave", Test_SameWave);
	Tests_Run("Guide_Split", Test_Split);
	Tests_Run("Guide_Same", Test_Same);
	Tests_Run("Guide_InList", Test_InList);
	Tests_End();
}

int Stage(float stuck, float factor = 1.0)
{
	return Guide_Stage(stuck, factor, 45.0, 90.0, 135.0, 120.0);
}

void Test_Stage()
{
	AssertEq("quiet at 44 s", Stage(44.0), GUIDE_QUIET);
	AssertEq("chat at 45 s", Stage(45.0), GUIDE_CHAT);
	AssertEq("still chat at 89 s", Stage(89.0), GUIDE_CHAT);
	AssertEq("marker at 90 s", Stage(90.0), GUIDE_MARK);
	AssertEq("the way at 135 s", Stage(135.0), GUIDE_ROUTE);
	AssertEq("a trail at 180 s", Stage(180.0), GUIDE_TRAIL);
	AssertEq("the exact action at 225 s", Stage(225.0), GUIDE_ACTION);
	AssertEq("nothing new at 344 s", Stage(344.0), GUIDE_ACTION);
	AssertEq("again at 345 s", Stage(345.0), GUIDE_ACTION + 1);
	AssertEq("again at 465 s", Stage(465.0), GUIDE_ACTION + 2);
	AssertEq("no repeat set", Guide_Stage(900.0, 1.0, 45.0, 90.0, 135.0, 0.0), GUIDE_ACTION);
	AssertEq("the way set before the marker", Guide_Stage(96.0, 1.0, 45.0, 90.0, 60.0, 0.0), GUIDE_ACTION);
}

void Test_StageNew()
{
	AssertEq("chat at 27 s", Stage(27.5, 0.6), GUIDE_CHAT);
	AssertEq("marker at 54 s", Stage(54.5, 0.6), GUIDE_MARK);
	AssertEq("the way at 81 s", Stage(81.5, 0.6), GUIDE_ROUTE);
	AssertEq("a trail at 108 s", Stage(108.5, 0.6), GUIDE_TRAIL);
	AssertEq("the exact action at 135 s", Stage(135.5, 0.6), GUIDE_ACTION);
	AssertEq("repeats are never closer", Stage(254.0, 0.6), GUIDE_ACTION);
}

void Test_NextAsk()
{
	AssertEq("the first !hint marks the goal", Guide_NextAsk(GUIDE_QUIET), GUIDE_MARK);
	AssertEq("also after the chat line", Guide_NextAsk(GUIDE_CHAT), GUIDE_MARK);
	AssertEq("then the way", Guide_NextAsk(GUIDE_MARK), GUIDE_ROUTE);
	AssertEq("then a trail", Guide_NextAsk(GUIDE_ROUTE), GUIDE_TRAIL);
	AssertEq("then the exact action", Guide_NextAsk(GUIDE_TRAIL), GUIDE_ACTION);
	AssertEq("and that again", Guide_NextAsk(GUIDE_ACTION + 3), GUIDE_ACTION);
}

void Test_SpotParse()
{
	GuideSpot spot;
	AssertTrue("a place with a label", Guide_SpotParse("#2541319 5680 -2190.5 -3626 Metal scraps", spot));
	AssertEq("id", spot.id, 2541319);
	AssertEq("opens at once", spot.after, 0);
	AssertEq("x", RoundToNearest(spot.at[0]), 5680);
	AssertEq("y", RoundToNearest(spot.at[1] * 10.0), -21905);
	AssertEq("z", RoundToNearest(spot.at[2]), -3626);
	AssertStrEq("label", spot.label, "Metal scraps");
	AssertTrue("a place after another", Guide_SpotParse("#36052>3033 -6072 -1676 -2440", spot));
	AssertEq("the other one", spot.after, 3033);
	AssertEq("its z", RoundToNearest(spot.at[2]), -2440);
	AssertStrEq("no label", spot.label, "");
	AssertFalse("it stands still", spot.moves);
	AssertTrue("a place that moves", Guide_SpotParse("#24138~ 3566.8 -3421 200 Destroy this ship", spot));
	AssertTrue("the marker stays on it", spot.moves);
	AssertEq("the moving one's x", RoundToNearest(spot.at[0]), 3567);
	AssertStrEq("the moving one's label", spot.label, "Destroy this ship");
	AssertFalse("no id", Guide_SpotParse("5680 -2190 -3626", spot));
	AssertFalse("two numbers", Guide_SpotParse("#5 5680 -2190", spot));
	AssertFalse("empty", Guide_SpotParse("", spot));
}

int Open(bool a, bool b, bool c, bool usedA = false)
{
	// The third opens when the first is gone.
	int id[3] = { 10, 20, 30 }, after[3] = { 0, 0, 10 };
	bool there[3], used[3];
	there[0] = a;
	there[1] = b;
	there[2] = c;
	used[0] = usedA;
	return Guide_SpotsOpen(id, after, there, used, 3);
}

void Test_SpotsOpen()
{
	AssertEq("both that are there", Open(true, true, true), 3);
	AssertEq("the disabled one is left out", Open(true, false, true), 1);
	AssertEq("the one that is used is left out", Open(true, true, true, true), 2);
	AssertEq("the one the first opened comes first", Open(false, true, true), 4);
	AssertEq("done with that too", Open(false, true, false), 2);
	AssertEq("none", Open(false, false, false), 0);
}

void Test_CountsAgain()
{
	AssertTrue("a door losing health", Guide_CountsAgain("func_breakable:door#5.OnHealthChanged"));
	AssertFalse("a control touched", Guide_CountsAgain("trigger_multiple:true_control1#65888.OnStartTouch"));
}

void Test_LineDistance()
{
	float a[3], b[3], p[3];
	b[0] = 100.0;
	p[0] = 50.0;
	p[1] = 30.0;
	p[2] = 500.0;
	AssertEq("beside it, height left out", RoundToNearest(Guide_LineDistance(a, b, p)), 30);
	p[0] = 140.0;
	AssertEq("past its end", RoundToNearest(Guide_LineDistance(a, b, p)), 50);
	AssertEq("a line of no length", RoundToNearest(Guide_LineDistance(a, a, b)), 100);
}

void Test_Climb()
{
	float way[4][3];
	int how[4], end;
	for (int i = 0; i < 4; i++)
	{
		way[i][0] = 100.0 * float(i);
	}
	AssertTrue("level ground", Guide_Climb(way, how, 4, 0, end) == GuideTurn_None);
	way[2][2] = 40.0;
	way[3][2] = 80.0;
	AssertTrue("stairs up", Guide_Climb(way, how, 4, 0, end) == GuideTurn_Up);
	AssertEq("to their end", end, 3);
	way[1][2] = -90.0;
	AssertTrue("stairs down", Guide_Climb(way, how, 4, 0, end) == GuideTurn_Down);
	how[1] = GUIDE_HOW_LADDER_UP;
	AssertTrue("a ladder", Guide_Climb(way, how, 4, 0, end) == GuideTurn_Ladder);
	way[1][2] = 0.0;
	how[1] = 0;
	way[2][0] = 900.0;
	AssertTrue("a slope far away", Guide_Climb(way, how, 4, 0, end) == GuideTurn_None);
}

void Test_Closer()
{
	AssertTrue("the first look counts", Guide_Closer(-1.0, 3000.0, 600.0));
	AssertTrue("600 units nearer", Guide_Closer(3000.0, 2400.0, 600.0));
	AssertFalse("a walk around the room", Guide_Closer(3000.0, 2700.0, 600.0));
	AssertFalse("further away", Guide_Closer(3000.0, 3500.0, 600.0));
}

void Test_Fight()
{
	AssertTrue("a robot killed early", Guide_FightCounts(30.0, 120.0));
	AssertFalse("only robots for 2 minutes", Guide_FightCounts(120.0, 120.0));
	AssertFalse("never with 0", Guide_FightCounts(0.0, 0.0));
}

void Test_SameWave()
{
	AssertTrue("the same wave", Guide_SameWave(3, 3));
	AssertFalse("a later wave", Guide_SameWave(3, 4));
	AssertTrue("a step of any wave", Guide_SameWave(3, 0));
	AssertTrue("a map with one wave", Guide_SameWave(0, 0));
}

void Test_AliveKind()
{
	AssertEq("giants", Guide_AliveKind("giants"), GUIDE_ALIVE_GIANTS);
	AssertEq("the boss", Guide_AliveKind("boss"), GUIDE_ALIVE_BOSS);
	AssertEq("tanks", Guide_AliveKind("tanks"), GUIDE_ALIVE_TANKS);
	AssertEq("no key", Guide_AliveKind(""), GUIDE_ALIVE_NONE);
	AssertEq("something else", Guide_AliveKind("robots"), GUIDE_ALIVE_NONE);
}

void Test_LiveSlots()
{
	int slots[3];
	int four[] = { 11, 12, 13, 14 };
	int later[] = { 13, 15 };
	int none[1];
	AssertFalse("nobody is out", Guide_LiveSlots(slots, sizeof(slots), none, 0));
	AssertTrue("four come", Guide_LiveSlots(slots, sizeof(slots), four, sizeof(four)));
	AssertEq("the first", slots[0], 11);
	AssertEq("the third, the fourth has no place", slots[2], 13);
	AssertTrue("two are down, one is new", Guide_LiveSlots(slots, sizeof(slots), later, sizeof(later)));
	AssertEq("the new one takes the free place", slots[0], 15);
	AssertEq("an empty place", slots[1], 0);
	AssertEq("who lives keeps the marker", slots[2], 13);
	AssertFalse("nothing new", Guide_LiveSlots(slots, sizeof(slots), later, sizeof(later)));
	AssertTrue("all are down", Guide_LiveSlots(slots, sizeof(slots), none, 0));
	AssertEq("no marker is left", slots[2], 0);
	int mixed[3] = { 7, 0, 0 };
	AssertTrue("after the places of the file", Guide_LiveSlots(mixed, sizeof(mixed), four, sizeof(four), 1));
	AssertEq("a place of the file stays", mixed[0], 7);
	AssertEq("the first robot comes after it", mixed[1], 11);
}

void Test_StillLives()
{
	AssertFalse("never seen", Guide_StillLives(100.0, 0.0, 5.0));
	AssertTrue("alive now", Guide_StillLives(100.0, 100.0, 5.0));
	AssertTrue("a comeback joins after 2 s", Guide_StillLives(102.0, 100.0, 5.0));
	AssertFalse("down for good", Guide_StillLives(105.0, 100.0, 5.0));
}

void Test_NameStart()
{
	AssertEq("a name", Guide_NameStart("Cymanic"), 0);
	AssertEq("a second one", Guide_NameStart("(1)Cymanic"), 3);
	AssertEq("no name", Guide_NameStart(""), 0);
	AssertEq("a name with a bracket", Guide_NameStart("(Cymanic)"), 0);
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
