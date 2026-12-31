// Tests of the pure rules of titan-mvm's stuck robot watch (titan-mvm/stuck-pure.sp, #1543): who
// counts as stuck, who is left alone, and when a robot is moved or removed.
// The same cases run in CI from scripts/game/mvm-stuck.test.ts.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/stuck-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm stuck robots",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/stuck-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-stuck");
	Tests_Run("Stuck_Wait", Test_Wait);
	Tests_Run("Stuck_Decide", Test_Decide);
	Tests_Run("Stuck_KnownDecide (#2085)", Test_KnownDecide);
	Tests_Run("Stuck_BossDecide", Test_BossDecide);
	Tests_Run("Stuck_LaterRoom (#5434)", Test_LaterRoom);
	Tests_Run("Stuck_Moves, Stuck_NearUnits (#3209)", Test_WalkedBack);
	Tests_Run("Stuck_Rooted", Test_Rooted);
	Tests_End();
}

void Test_Wait()
{
	AssertEq("a walking robot", Stuck_Wait(false, false), 10);
	AssertEq("a Sniper, Engineer, Spy or Medic", Stuck_Wait(true, false), 20);
	AssertEq("a door or defender in the way", Stuck_Wait(false, true), 30);
}

void Test_KnownDecide()
{
	AssertEq("4 s at a known spot", Stuck_KnownDecide(4, 1, 0, false, false), STUCK_MOVE);
	AssertEq("not yet", Stuck_KnownDecide(3, 1, 0, false, false), STUCK_LEAVE);
	AssertEq("stands on purpose", Stuck_KnownDecide(300, 0, 0, false, false), STUCK_LEAVE);
	AssertEq("a door or defender in the way", Stuck_KnownDecide(20, 9, 0, false, true), STUCK_LEAVE);
	AssertEq("a Sniper", Stuck_KnownDecide(20, 9, 0, true, false), STUCK_LEAVE);
	AssertEq("moved before", Stuck_KnownDecide(4, 1, 1, false, false), STUCK_LEAVE);
}

void Test_WalkedBack()
{
	AssertEq("far away, its moves are forgotten", Stuck_Moves(1, 0, true), 0);
	AssertEq("far away and back, the move counts", Stuck_Moves(1, 1, true), 1);
	AssertEq("back for the second time", Stuck_Moves(0, 2, false), 2);
	AssertEq("stuck close to where it was put", Stuck_Moves(1, 0, false), 1);
	AssertEq("first move", Stuck_NearUnits(0), 64);
	AssertEq("walked back once", Stuck_NearUnits(1), 314);
	AssertEq("walked back twice", Stuck_NearUnits(2), 564);
}

void Test_Rooted()
{
	AssertEq("a boss with no speed", Stuck_Rooted(0.00024), true);
	AssertEq("a Scout at one hundredth", Stuck_Rooted(4.0), true);
	AssertEq("a giant Heavy with a spinning Minigun", Stuck_Rooted(55.0), false);
}

void Test_BossDecide()
{
	AssertEq("a plain robot stuck in a boss fight", Stuck_BossDecide(20, false, false), STUCK_REMOVE);
	AssertEq("not yet", Stuck_BossDecide(19, false, false), STUCK_LEAVE);
	AssertEq("a door or defender in the way", Stuck_BossDecide(29, false, true), STUCK_LEAVE);
	AssertEq("a door that stays shut", Stuck_BossDecide(30, false, true), STUCK_REMOVE);
	AssertEq("a boss or a story helper", Stuck_BossDecide(600, true, false), STUCK_LEAVE);
}

void Test_LaterRoom()
{
	AssertEq("in the room of the boss", Stuck_LaterRoom(930.0, 912.0, 800), false);
	AssertEq("in a room above", Stuck_LaterRoom(2000.0, 912.0, 800), true);
	AssertEq("in a room below", Stuck_LaterRoom(-2000.0, 912.0, 800), true);
	AssertEq("a map without the key", Stuck_LaterRoom(5100.0, 912.0, 0), false);
}

void Test_Decide()
{
	AssertEq("stuck 10 s", Stuck_Decide(10, 7, 0, false, false), STUCK_MOVE);
	AssertEq("not yet", Stuck_Decide(9, 7, 0, false, false), STUCK_LEAVE);
	AssertEq("stands on purpose", Stuck_Decide(300, 0, 0, false, false), STUCK_LEAVE);
	AssertEq("its bot only just reports it", Stuck_Decide(300, 2, 0, false, false), STUCK_LEAVE);
	AssertEq("a Sniper gets longer", Stuck_Decide(15, 12, 0, true, false), STUCK_LEAVE);
	AssertEq("a stuck Sniper", Stuck_Decide(20, 12, 0, true, false), STUCK_MOVE);
	AssertEq("a door may open", Stuck_Decide(29, 20, 0, false, true), STUCK_LEAVE);
	AssertEq("second move", Stuck_Decide(10, 7, 1, false, false), STUCK_MOVE);
	AssertEq("still stuck after two moves", Stuck_Decide(10, 7, 2, false, false), STUCK_REMOVE);
	AssertEq("standing after two moves", Stuck_Decide(60, 0, 2, false, false), STUCK_LEAVE);
}
