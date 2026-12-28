// Tests of reading a task's rule (include/titan/law/compile.inc) with the real JSON extension. The console also gets the
// milliseconds that all rules of a player with a full task list take: they are read in one frame (titantf/titan#2834).
#pragma semicolon 1
#pragma newdecls required
#pragma dynamic 65536

#include <sourcemod>
#include <profiler>
#include <ripext>
#include <titan/law/filter>
#include <titan/law/compile>

#include "harness.sp"

#define RULES 200
#define RULE "{\"v\":1,\"killTypes\":{\"any\":[1,2]},\"gamemodes\":{\"any\":[\"MvM\",\"x1000\"]},\"maps\":{\"any\":[{\"pattern\":\"mvm_\",\"match\":\"contains\",\"caseSensitive\":false}]},\"self\":{\"classes\":[\"soldier\",\"demoman\"],\"weapons\":{\"any\":[18,205,237]}},\"target\":{\"kind\":\"robot\",\"giant\":true,\"teams\":[\"blue\"]}}"

public Plugin myinfo =
{
	name = "Titan tests: reading a rule",
	author = "Titan",
	description = "SourceMod tests of titan/law/compile.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

LawCompiledFilter g_Out; // too big for the stack

public void OnPluginStart()
{
	Tests_Begin("titan-law-compile");
	Tests_Run("a normal rule", Test_Rule);
	Tests_Run("a rule with an unknown part", Test_Unknown);
	Tests_Run("a full task list", Test_Time);
	Tests_End();
}

bool Read(const char[] json)
{
	JSONObject rule = JSONObject.FromString(json);
	AssertTrue("the text is JSON", rule != null);
	bool ok = Law_CompileFilter(rule, g_Out);
	delete rule;
	return ok;
}

void Test_Rule()
{
	AssertTrue("it is read in full", Read(RULE));
	AssertEq("Soldier and Demoman", g_Out.self.classMask, (1 << 3) | (1 << 4));
	AssertEq("three weapons", g_Out.self.weapons.anyCount, 3);
	AssertEq("giants only", g_Out.target.giant, 1);
	AssertEq("one map", g_Out.mapAnyCount, 1);
}

void Test_Unknown()
{
	AssertFalse("it counts nothing", Read("{\"v\":1,\"weather\":\"rain\"}"));
}

void Test_Time()
{
	JSONObject rule = JSONObject.FromString(RULE);
	ArrayList kept = new ArrayList(sizeof(LawCompiledFilter));
	Profiler clock = new Profiler();
	clock.Start();
	for (int i = 0; i < RULES; i++)
	{
		Law_CompileFilter(rule, g_Out);
		kept.PushArray(g_Out, sizeof(g_Out));
	}
	clock.Stop();
	PrintToServer("%d rules read in %.1f ms", RULES, clock.Time * 1000.0);
	AssertEq("all are kept", kept.Length, RULES);
	delete clock;
	delete kept;
	delete rule;
}
