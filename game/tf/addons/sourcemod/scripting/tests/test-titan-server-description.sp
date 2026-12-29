// Tests of the "Game" column in TF2's server browser (titan-server/names.sp, #4920).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-server/names.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server game description",
	author = "Titan",
	description = "SourceMod tests of Names_GameDescription",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server-description");
	Tests_Run("Names_GameDescription the mode of the map", Test_Mode);
	Tests_Run("Names_GameDescription the wave in MvM", Test_Wave);
	Tests_End();
}

void Test_Mode()
{
	char text[100];
	Names_GameDescription("Machine Attacks", 0, 0, false, text, sizeof(text));
	AssertStrEq("no wave", text, "Machine Attacks");
	Names_GameDescription("Jump", 0, 0, true, text, sizeof(text));
	AssertStrEq("Multi-Mod", text, "Jump (Multi-Mod)");
}

void Test_Wave()
{
	char text[100];
	Names_GameDescription("MvM", 3, 7, false, text, sizeof(text));
	AssertStrEq("the wave", text, "MvM (Wave 3/7)");
	Names_GameDescription("MvM", 3, 7, true, text, sizeof(text));
	AssertStrEq("the wave wins over Multi-Mod", text, "MvM (Wave 3/7)");
	// The next map starts with no wave: nothing of the old text is left.
	Names_GameDescription("MvM", 0, 7, false, text, sizeof(text));
	AssertStrEq("no wave yet", text, "MvM");
}
