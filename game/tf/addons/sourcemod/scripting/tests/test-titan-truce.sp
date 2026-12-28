// Tests of titan-consumables/truce.sp (#2461) with a real Merasmus: TF2 calls a truce on a Valve map, and none in MvM.
// The Plugin tests workflow runs it on koth_viaduct. Everything happens in one frame, so the map's game mode is itself
// again before the game notices. A truce stays on until the boss is really gone, at the end of the frame, so the test
// without one goes first.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
// The stocks know titan-api, which this server does not run.
#undef REQUIRE_PLUGIN
#include <titan/common/stocks>
#define REQUIRE_PLUGIN

#include "harness.sp"
#include "../titan-consumables/truce.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan truce",
	author = "Titan",
	description = "SourceMod tests of titan-consumables/truce.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	FindConVar("tf_forced_holiday").SetInt(2); // Halloween, as on our servers
	Truce_Init();
	Truce_OnMapStart(); // the map runs already
	Tests_Begin("titan-truce");
	Tests_Run("no truce in MvM", Test_NoTruce);
	Tests_Run("Merasmus calls a truce outside MvM", Test_Truce);
	Tests_End();
}

public void OnMapEnd()
{
	Truce_OnMapEnd();
}

/** Whether there is a truce while a Merasmus is there. */
static bool TruceWithBoss()
{
	int boss = CreateEntityByName("merasmus");
	AssertTrue("a boss", boss != -1);
	DispatchSpawn(boss);
	bool truce = GameRules_GetProp("m_bTruceActive") != 0;
	RemoveEntity(boss); // marked at once, gone at the end of the frame
	return truce;
}

void Test_Truce()
{
	AssertFalse("none before", GameRules_GetProp("m_bTruceActive") != 0);
	AssertTrue("with the boss", TruceWithBoss());
}

void Test_NoTruce()
{
	AssertFalse("none before", GameRules_GetProp("m_bTruceActive") != 0);
	GameRules_SetProp("m_bPlayingMannVsMachine", 1);
	bool truce = TruceWithBoss();
	GameRules_SetProp("m_bPlayingMannVsMachine", 0);
	AssertFalse("with the boss", truce);
}
