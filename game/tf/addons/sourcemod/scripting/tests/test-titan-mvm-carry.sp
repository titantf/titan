// Tests of the carry rules of an MvM Cash Pack (titan-mvm/cash-carry-pure.sp, #1539): used in setup it
// waits when the mission or map changes before the wave starts, and is given exactly once.
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/cash-carry-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm carry",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/cash-carry-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

#define ONE 11
#define TWO 22

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-carry");
	Tests_Run("a mission change carries it once", Test_Once);
	Tests_Run("a second change carries it again", Test_Again);
	Tests_Run("a started wave uses it up", Test_Wave);
	Tests_Run("a map start", Test_Map);
	Tests_Run("a new pack while one waits", Test_Both);
	Tests_Run("Carry_Fits", Test_Fits);
	Tests_Run("the file", Test_File);
	Tests_End();
}

static ArrayList NewList()
{
	return new ArrayList(sizeof(CarryEntry));
}

void Test_Once()
{
	ArrayList list = NewList();
	char old[CARRY_NAME];
	Carry_Use(list, ONE, 5000, "mvm_a", "a_easy", 1000);
	AssertEq("nothing waits in the same setup", Carry_Waiting(list, ONE), 0);
	AssertTrue("the change counts", Carry_MissionChanged(list));
	AssertEq("the full amount waits", Carry_Waiting(list, ONE), 5000);
	AssertFalse("a second reset adds nothing", Carry_MissionChanged(list));
	AssertEq("still once", Carry_Waiting(list, ONE), 5000);
	AssertEq("another player has none", Carry_Take(list, TWO, old, sizeof(old)), 0);
	AssertEq("given", Carry_Take(list, ONE, old, sizeof(old)), 5000);
	AssertStrEq("the old mission", old, "a_easy");
	AssertEq("a rejoin gets nothing", Carry_Take(list, ONE, old, sizeof(old)), 0);
	AssertEq("nobody left", list.Length, 0);
	delete list;
}

void Test_Again()
{
	ArrayList list = NewList();
	char old[CARRY_NAME];
	Carry_Use(list, ONE, 5000, "mvm_a", "a_easy", 1000);
	Carry_MissionChanged(list);
	int amount = Carry_Take(list, ONE, old, sizeof(old));
	Carry_Use(list, ONE, amount, "mvm_a", "a_hard", 2000);
	Carry_MissionChanged(list);
	AssertEq("carried again", Carry_Take(list, ONE, old, sizeof(old)), 5000);
	AssertStrEq("from the second mission", old, "a_hard");
	delete list;
}

void Test_Wave()
{
	ArrayList list = NewList();
	Carry_Use(list, ONE, 5000, "mvm_a", "a_easy", 1000);
	Carry_Use(list, TWO, 700, "mvm_a", "a_easy", 1000);
	Carry_MissionChanged(list);
	Carry_Use(list, ONE, 300, "mvm_a", "a_hard", 2000);
	AssertTrue("the wave uses it up", Carry_WaveStarted(list));
	AssertFalse("once", Carry_WaveStarted(list));
	AssertFalse("nothing left to carry", Carry_MissionChanged(list));
	AssertEq("what waits stays, this player", Carry_Waiting(list, ONE), 5000);
	AssertEq("what waits stays, the other", Carry_Waiting(list, TWO), 700);
	delete list;
}

void Test_Map()
{
	ArrayList list = NewList();
	Carry_Use(list, ONE, 5000, "mvm_a", "a_easy", 1000);
	AssertFalse("plugin loaded again, same setup", Carry_MapStarted(list, "mvm_a", "a_easy", 1500));
	AssertEq("still in the player's cash", Carry_Used(list, ONE), 5000);
	AssertTrue("the same map started again", Carry_MapStarted(list, "mvm_a", "", 66));
	AssertEq("waits", Carry_Waiting(list, ONE), 5000);
	Carry_Use(list, TWO, 700, "mvm_a", "a_easy", 1000);
	AssertTrue("another map", Carry_MapStarted(list, "mvm_b", "", 4000));
	AssertEq("waits too", Carry_Waiting(list, TWO), 700);
	Carry_Use(list, TWO, 100, "mvm_b", "b_easy", 5000);
	AssertTrue("another mission while the plugin was away", Carry_MapStarted(list, "mvm_b", "b_hard", 6000));
	AssertEq("both amounts", Carry_Waiting(list, TWO), 800);
	delete list;
}

void Test_Both()
{
	ArrayList list = NewList();
	char old[CARRY_NAME];
	Carry_Use(list, ONE, 5000, "mvm_a", "a_easy", 1000);
	Carry_MissionChanged(list);
	Carry_Use(list, ONE, 300, "mvm_a", "a_hard", 2000);
	AssertEq("only what waits is given", Carry_Take(list, ONE, old, sizeof(old)), 5000);
	AssertEq("the new one is still in use", Carry_Used(list, ONE), 300);
	Carry_Use(list, ONE, 0, "mvm_a", "a_hard", 2000);
	AssertEq("nothing given, nothing counted", Carry_Used(list, ONE), 300);
	Carry_Use(list, ONE, CARRY_MOST, "mvm_a", "a_hard", 2000);
	AssertEq("a sum stops at the limit", Carry_Used(list, ONE), CARRY_MOST);
	delete list;
}

void Test_Fits()
{
	AssertTrue("just fits", Carry_Fits(25000, 5000, 30000));
	AssertFalse("one too many", Carry_Fits(25001, 5000, 30000));
	AssertFalse("more than the limit", Carry_Fits(0, 30001, 30000));
	AssertTrue("without the cap", Carry_Fits(1000000, 500000, CARRY_MOST));
}

void Test_File()
{
	char path[PLATFORM_MAX_PATH], old[CARRY_NAME];
	BuildPath(Path_SM, path, sizeof(path), "data/titan-mvm-carry-test.txt");
	ArrayList list = NewList();
	Carry_Use(list, ONE, 5000, "mvm_a", "a_easy", 1000);
	Carry_MissionChanged(list);
	Carry_Use(list, TWO, 700, "mvm_a", "a_hard", 2000);
	Carry_ToFile(list, path);
	ArrayList back = NewList();
	AssertTrue("read", Carry_FromFile(back, path));
	AssertEq("both players", back.Length, 2);
	AssertEq("one waits", Carry_Waiting(back, ONE), 5000);
	AssertEq("one is in use", Carry_Used(back, TWO), 700);
	AssertFalse("the same map goes on", Carry_MapStarted(back, "mvm_a", "a_hard", 2500));
	AssertEq("given after a restart", Carry_Take(back, ONE, old, sizeof(old)), 5000);
	AssertStrEq("with its mission", old, "a_easy");
	DeleteFile(path);
	AssertFalse("no file", Carry_FromFile(back, path));
	AssertEq("no players", back.Length, 0);
	delete list;
	delete back;
}
