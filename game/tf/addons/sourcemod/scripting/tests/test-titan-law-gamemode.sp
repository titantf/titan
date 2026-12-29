// Tests of a rule's game modes against the server's names
// (include/titan/law/gamemode.inc): a rule for x1000 servers counts there and
// nowhere else (#1773). And what a map name says (include/titan/common/mapname.inc).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/mapname>
#include <titan/law/filter>
#include <titan/law/gamemode>

#include "harness.sp"
#include "../titan-modes/names.sp"

public Plugin myinfo =
{
	name = "Titan tests: a rule's game modes",
	author = "Titan",
	description = "SourceMod tests of titan/law/gamemode.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-law-gamemode");
	Tests_Run("x1000 servers", Test_X1000);
	Tests_Run("Machine Attacks", Test_MachineAttacks);
	Tests_Run("on hold", Test_OnHold);
	Tests_Run("Names_Gamemode", Test_Names);
	Tests_Run("VS Saxton Hale (#5180)", Test_SaxtonHale);
	Tests_Run("Titan_MapNameStarts", Test_MapNameStarts);
	Tests_End();
}

void Test_X1000()
{
	AssertTrue("the x1000 server", Law_GamemodeRuleMatches("*x1000", "x1000"));
	AssertTrue("a mode with x1000", Law_GamemodeRuleMatches("*x1000", "Orange x1000"));
	AssertTrue("with the detected mode", Law_GamemodeRuleMatches("*x1000", "MvM x1000|MvM"));
	AssertFalse("an x10 server", Law_GamemodeRuleMatches("*x1000", "Orange x10"));
	AssertFalse("a normal server", Law_GamemodeRuleMatches("*x1000", "Orange"));
}

void Test_MachineAttacks()
{
	AssertTrue("its own name", Law_GamemodeRuleMatches("*machine attacks", "Machine Attacks"));
	AssertFalse("MvM", Law_GamemodeRuleMatches("*machine attacks", "MvM"));
}

void Test_OnHold()
{
	AssertFalse("counts on no server", Law_GamemodeRuleMatches("paused", "MvM x1000|MvM"));
}

void Test_Names()
{
	char name[128];
	Names_Gamemode("MvM x1000", "mvm", "MvM", "mvm_decoy", name, sizeof(name));
	AssertStrEq("server type and mode", name, "MvM x1000|MvM");
	Names_Gamemode("mvm", "mvm", "MvM", "mvm_decoy", name, sizeof(name));
	AssertStrEq("the same", name, "mvm");
	Names_Gamemode("", "mvm", "MvM", "mvm_decoy", name, sizeof(name));
	AssertStrEq("no server type", name, "MvM");
	Names_Gamemode("Idle", "", "", "vsh_silo_park_b1", name, sizeof(name));
	AssertStrEq("no mode", name, "Idle");
}

void Test_SaxtonHale()
{
	char name[128];
	Names_Gamemode("Freak Fortress x10", "freakfortress", "Freak Fortress x10", "vsh_silo_park_b1", name, sizeof(name));
	AssertStrEq("a community map", name, "VS Saxton Hale|Freak Fortress x10");
	AssertTrue("a task for VS Saxton Hale", Law_GamemodeRuleMatches("*vs saxton hale", name));
	AssertTrue("a task for Freak Fortress", Law_GamemodeRuleMatches("*freak fortress", name));
	AssertFalse("not Valve's own mode", Law_GamemodeRuleMatches("Official VS Saxton Hale", name));
	Names_Gamemode("Freak Fortress x10", "freakfortress", "Freak Fortress x10", "ff2_military", name, sizeof(name));
	AssertFalse("a Freak Fortress map", Law_GamemodeRuleMatches("*vs saxton hale", name));
	Names_Gamemode("Deathrun", "deathrun", "Deathrun", "vsh_dr_bank_v12a", name, sizeof(name));
	AssertStrEq("a Deathrun map", name, "Deathrun");
	Names_Gamemode("Official VS Saxton Hale", "official-vsh", "Official VS Saxton Hale", "vsh_skirmish", name, sizeof(name));
	AssertStrEq("Valve's own map", name, "Official VS Saxton Hale");
	AssertTrue("a task there", Law_GamemodeRuleMatches("*vs saxton hale", name));
}

void Test_MapNameStarts()
{
	AssertTrue("a bowling map", Titan_MapNameStarts("bowl_alley_rc1", "bowl_"));
	AssertTrue("any case", Titan_MapNameStarts("Bowl_alley", "bowl_"));
	AssertTrue("from the Workshop", Titan_MapNameStarts("workshop/bowl_alley.ugc123", "bowl_"));
	AssertFalse("Dustbowl", Titan_MapNameStarts("cp_dustbowl_infinity", "bowl_"));
	AssertFalse("Dustbowl from the Workshop", Titan_MapNameStarts("workshop/cp_dustbowl_infinity.ugc3849877005", "bowl_"));
	AssertFalse("a zombie Dustbowl", Titan_MapNameStarts("szf_dustbowl_b2", "bowl_"));
	AssertFalse("no map yet", Titan_MapNameStarts("", "bowl_"));
}
