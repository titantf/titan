// Tests of titan-server/navguns.sp (#5172) on the map of the test server: TF2 searches once a frame for a sentry gun
// off the bots' map, and one on it keeps its area.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <profiler>

#include "harness.sp"
#include "../titan-server/navguns.sp"

/** As many as areas on mvm_5gorge_cp. */
#define SEARCHES 3000

Handle g_hUpdate;

public Plugin myinfo =
{
	name = "Titan tests: titan-server sentry guns off the map",
	author = "Titan",
	description = "SourceMod tests of titan-server/navguns.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server-navguns");
	Tests_Run("NavGuns_Find", Test_Find);
	if (g_hNavGuns != null && g_hUpdate != null)
	{
		Tests_Run("a sentry gun on the map", Test_On);
		Tests_Run("a sentry gun on a thing of the map", Test_Thing);
		Tests_Run("a sentry gun off the map", Test_Off);
	}
	Tests_End();
}

void Test_Find()
{
	AssertTrue("TF2's functions are found", NavGuns_Find());
	GameData conf = new GameData(NAVGUNS_GAMEDATA);
	StartPrepSDKCall(SDKCall_Entity);
	PrepSDKCall_SetFromConf(conf, SDKConf_Signature, NAVGUNS_UPDATE);
	g_hUpdate = EndPrepSDKCall();
	delete conf;
	AssertTrue("TF2's search can be called", g_hUpdate != null);
}

int Gun(float up)
{
	int spot = FindEntityByClassname(-1, "info_player_teamspawn"), gun = CreateEntityByName("obj_sentrygun");
	float where[3];
	GetEntPropVector(spot, Prop_Data, "m_vecAbsOrigin", where);
	where[2] += up;
	DispatchKeyValueVector(gun, "origin", where);
	DispatchKeyValueInt(gun, "TeamNum", 2);
	DispatchKeyValue(gun, "spawnflags", "10");
	DispatchSpawn(gun);
	TeleportEntity(gun, where, NULL_VECTOR, NULL_VECTOR);
	return gun;
}

/** The time of so many searches in one frame, in ms. */
float Search(int gun)
{
	Profiler clock = new Profiler();
	clock.Start();
	for (int i = 0; i < SEARCHES; i++)
	{
		SDKCall(g_hUpdate, gun);
	}
	clock.Stop();
	float ms = clock.Time * 1000.0;
	delete clock;
	return ms;
}

void Test_On()
{
	int gun = Gun(0.0);
	SDKCall(g_hUpdate, gun);
	AssertTrue("TF2 has its area", SDKCall(g_hNavGunsLast, gun) != 0);
	NavGuns_Look();
	AssertEq("not listed", g_iNavGunsCount, 0);
	RemoveEntity(gun);
}

/** On a lift or another thing of the map TF2 has the area, but searches again each time. */
void Test_Thing()
{
	int gun = Gun(0.0), thing = CreateEntityByName("info_target");
	SDKCall(g_hUpdate, gun);
	SetEntPropEnt(gun, Prop_Data, "m_hGroundEntity", thing);
	int area = SDKCall(g_hNavGunsLast, gun);
	NavGuns_Look();
	AssertEq("listed", g_iNavGunsCount, 1);
	NavGuns_Switch(true);
	Search(gun);
	NavGuns_Switch(false);
	AssertEq("all but the first left out", g_iNavGunsWorst, SEARCHES - 1);
	AssertEq("its area stays", SDKCall(g_hNavGunsLast, gun), area);
	NavGuns_OnMapEnd();
	SetEntPropEnt(gun, Prop_Data, "m_hGroundEntity", -1);
	RemoveEntity(gun);
	RemoveEntity(thing);
}

void Test_Off()
{
	int gun = Gun(300.0);
	float before = Search(gun);
	AssertEq("TF2 has no area", SDKCall(g_hNavGunsLast, gun), 0);
	NavGuns_Look();
	AssertEq("listed", g_iNavGunsCount, 1);
	NavGuns_Switch(true);
	float after = Search(gun);
	NavGuns_Switch(false);
	AssertEq("all but the first left out", g_iNavGunsWorst, SEARCHES - 1);
	PrintToServer("%d searches in one frame: %.1f ms, with the fix %.1f ms", SEARCHES, before, after);
	AssertTrue("faster", after < before);
	Search(gun);
	AssertEq("nothing left out when it is off", g_iNavGunsWorst, SEARCHES - 1);
	// TF2 looks for the area of a new sentry gun when it spawns. One that comes onto the map after that has none yet, and
	// gets it from the first search with the hook on.
	int other = Gun(300.0);
	float where[3];
	GetEntPropVector(FindEntityByClassname(-1, "info_player_teamspawn"), Prop_Data, "m_vecAbsOrigin", where);
	TeleportEntity(other, where, NULL_VECTOR, NULL_VECTOR);
	AssertEq("the other has no area yet", SDKCall(g_hNavGunsLast, other), 0);
	NavGuns_Look();
	AssertEq("both listed", g_iNavGunsCount, 2);
	NavGuns_Switch(true);
	Search(other);
	NavGuns_Switch(false);
	AssertTrue("the other has its area", SDKCall(g_hNavGunsLast, other) != 0);
	NavGuns_Look();
	AssertEq("only the first is left", g_iNavGunsCount, 1);
	NavGuns_OnMapEnd();
	RemoveEntity(gun);
	RemoveEntity(other);
}
