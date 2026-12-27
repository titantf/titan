// Tests of titan-server/hookkeep.sp (#2632): one lasting hook for each class of weapon.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>

#include "harness.sp"
#include "../titan-server/hookkeep.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server weapon hooks",
	author = "Titan",
	description = "SourceMod tests of titan-server/hookkeep.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	HookKeep_Init();
	Tests_Begin("titan-server-hookkeep");
	Tests_Run("SourceMod's critical hit functions are found", Test_Found);
	Tests_Run("The first weapon of a class gets the hook", Test_FirstOfClass);
	Tests_Run("Other entities do not", Test_NoWeapon);
	Tests_End();
}

void Test_Found()
{
	AssertTrue("with crits", g_hHookKeep[0] != null);
	AssertTrue("without crits", g_hHookKeep[1] != null);
}

void Test_FirstOfClass()
{
	int bat = CreateEntityByName("tf_weapon_bat");
	int second = CreateEntityByName("tf_weapon_bat");
	int bow = CreateEntityByName("tf_weapon_compound_bow");
	bool first = HookKeep_Add(bat);
	bool again = HookKeep_Add(second);
	bool other = HookKeep_Add(bow);
	RemoveEntity(bat);
	RemoveEntity(second);
	RemoveEntity(bow);
	AssertTrue("the first bat", first);
	AssertFalse("the second bat", again);
	AssertTrue("the first bow", other);
	AssertEq("classes done", g_hHookKeepClasses.Length, 2);
}

void Test_NoWeapon()
{
	int prop = CreateEntityByName("info_target");
	int done = g_hHookKeepClasses.Length;
	bool added = HookKeep_Add(prop);
	RemoveEntity(prop);
	AssertFalse("an info_target", added);
	AssertEq("classes done", g_hHookKeepClasses.Length, done);
}
