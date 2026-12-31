// Tests of the map vote's Workshop names (game/server/plugins/umc/include/umc_workshop.inc, #2299) in a real TF2 server:
// the map list says "workshop_<id>", and only "workshop/<id>" is a map for the game.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <profiler>

#include "harness.sp"
#include "../../../../../server/plugins/umc/include/umc_workshop.inc"

public Plugin myinfo =
{
	name = "Titan tests: Workshop maps in the map vote",
	author = "Titan",
	description = "SourceMod tests of umc/include/umc_workshop.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

#define LISTED "workshop_3238254048"    // a Workshop map of game/custom/hub/umc_mapcycle.txt

public void OnPluginStart()
{
	Tests_Begin("umc-workshop");
	Tests_Run("UMC_GameMap", Test_GameMap);
	Tests_Run("UMC_ListMap", Test_ListMap);
	Tests_Run("the game's own name of a map that is not there", Test_GameName);
	Tests_Run("the game takes a listed Workshop map", Test_Valid);
	Tests_Run("a listed Workshop map becomes the next map", Test_NextMap);
	Tests_End();
}

void Game(const char[] map, const char[] expected)
{
	char name[PLATFORM_MAX_PATH];
	UMC_GameMap(map, name, sizeof(name));
	AssertStrEq(map, name, expected);
}

void Listed(const char[] map, const char[] expected)
{
	char name[PLATFORM_MAX_PATH];
	UMC_ListMap(map, name, sizeof(name));
	AssertStrEq(map, name, expected);
}

void Test_GameMap()
{
	Game(LISTED, "workshop/3238254048");
	Game("workshop/3238254048", "workshop/3238254048");
	Game("cp_dustbowl", "cp_dustbowl");
	Game("workshop_night", "workshop_night");
	Game("workshop_", "workshop_");
	Game("workshop", "workshop");
	Game("", "");
}

void Test_ListMap()
{
	Listed("workshop/gg_example_v2.ugc3238254048", LISTED);
	Listed("workshop/3238254048", LISTED);
	Listed(LISTED, LISTED);
	Listed("koth_viaduct", "koth_viaduct");
	Listed("workshop/night", "workshop/night");
}

// Why a row of the map vote shows the list's name and does not ask the game for it (#5833). The console gets the time.
void Test_GameName()
{
	char name[PLATFORM_MAX_PATH], map[PLATFORM_MAX_PATH];
	GetMapDisplayName("koth_viaduc", name, sizeof(name));
	PrintToServer("the game calls koth_viaduc \"%s\"", name);
	AssertFalse("the game gives the name of another map", StrEqual(name, "koth_viaduc"));

	Handle timer = CreateProfiler();
	for (int there = 0; there < 2; there++)
	{
		StartProfiling(timer);
		for (int i = 0; i < 22; i++)
		{
			FormatEx(map, sizeof(map), there ? "koth_viaduct" : "cp_no_such_map_%d", i);
			GetMapDisplayName(map, name, sizeof(name));
		}
		StopProfiling(timer);
		PrintToServer("22 names from the game, maps %s: %.1f ms", there ? "on the disk" : "not on the disk", GetProfilerTime(timer) * 1000.0);
	}
	CloseHandle(timer);
}

void Test_Valid()
{
	AssertFalse("the listed name is no map for the game", IsMapValid(LISTED));
	AssertTrue("a listed Workshop map", UMC_IsGameMap(LISTED));
	AssertTrue("a map on disk", UMC_IsGameMap("koth_viaduct"));
	AssertFalse("a map that is not there", UMC_IsGameMap("cp_no_such_map_2299"));
}

void Test_NextMap()
{
	char before[PLATFORM_MAX_PATH], name[PLATFORM_MAX_PATH];
	bool had = GetNextMap(before, sizeof(before));
	UMC_GameMap(LISTED, name, sizeof(name));
	AssertTrue("SetNextMap takes it", SetNextMap(name));
	AssertTrue("there is a next map", GetNextMap(name, sizeof(name)));
	AssertStrEq("the next map", name, "workshop/3238254048");
	if (had)
	{
		SetNextMap(before);
	}
}
