// Tests of a setting whose default changed in a plugin update (titan/common/convar.inc, #4048).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

/** The setting as the version before made it: SourceMod's own native. */
ConVar OldSetting(const char[] name, const char[] value)
{
	return CreateConVar(name, value);
}

#include <titan/common/convar>
#include "harness.sp"

public Plugin myinfo =
{
	name = "Titan tests: settings",
	author = "Titan",
	description = "SourceMod tests of titan/common/convar.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-convar");
	Tests_Run("SourceMod keeps the old value", Test_SourceModKeeps);
	Tests_Run("a changed default applies", Test_NewDefault);
	Tests_Run("a value of staff stays", Test_StaffValue);
	Tests_Run("a default past the old limit", Test_NewLimit);
	Tests_Run("a new setting", Test_NewSetting);
	Tests_End();
}

public void Test_SourceModKeeps()
{
	OldSetting("titan_test_kept", "1");
	AssertEq("still the old one", OldSetting("titan_test_kept", "2").IntValue, 1);
}

public void Test_NewDefault()
{
	OldSetting("titan_test_default", "1");
	AssertEq("the new one", CreateConVar("titan_test_default", "2").IntValue, 2);
	AssertEq("also after another load", CreateConVar("titan_test_default", "2").IntValue, 2);
}

public void Test_StaffValue()
{
	OldSetting("titan_test_staff", "1").SetInt(5);
	AssertEq("not touched", CreateConVar("titan_test_staff", "2").IntValue, 5);
}

public void Test_NewLimit()
{
	OldSetting("titan_test_limit", "1").SetBounds(ConVarBound_Upper, true, 5.0);
	AssertEq("not cut", CreateConVar("titan_test_limit", "8", "a test", _, true, 0.0, true, 10.0).IntValue, 8);
}

public void Test_NewSetting()
{
	AssertEq("its default", CreateConVar("titan_test_new", "3", "a test", _, true, 0.0, true, 10.0).IntValue, 3);
}
