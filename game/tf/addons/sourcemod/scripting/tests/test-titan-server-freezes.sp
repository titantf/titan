// Tests of titan-server/freezes-pure.sp (#2505): which gap between two frames gets a log line, and what came before it.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-server/freezes-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server freezes",
	author = "Titan",
	description = "SourceMod tests of titan-server/freezes-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server-freezes");
	Tests_Run("Freeze_Is", Test_Is);
	Tests_Run("Freeze_Before", Test_Before);
	Tests_Run("Freeze_Parts", Test_Parts);
	Tests_Run("Freeze_Span", Test_Span);
	Tests_Run("Freeze_Beyond", Test_Beyond);
	Tests_Run("Freeze_GroupOver", Test_GroupOver);
	Tests_End();
}

void Test_Is()
{
	AssertTrue("100 ms with a player", Freeze_Is(100, 60.0, 1));
	AssertFalse("99 ms", Freeze_Is(99, 60.0, 1));
	AssertFalse("nobody on", Freeze_Is(500, 60.0, 0));
	AssertFalse("the map still starts", Freeze_Is(500, 9.0, 12));
	AssertTrue("the map has started", Freeze_Is(500, 10.0, 12));
}

void Test_Span()
{
	AssertTrue("the map loads", Freeze_Span(0.0) == 0);
	AssertTrue("10 s", Freeze_Span(10.0) == 1);
	AssertTrue("just under a minute", Freeze_Span(59.9) == 1);
	AssertTrue("a minute", Freeze_Span(60.0) == 2);
	AssertTrue("5 min", Freeze_Span(300.0) == -1);
}

void Test_GroupOver()
{
	AssertFalse("no freeze waits", Freeze_GroupOver(0, 100.0, 500.0));
	AssertFalse("its minute still runs", Freeze_GroupOver(3, 100.0, 159.0));
	AssertTrue("its minute is over", Freeze_GroupOver(3, 100.0, 160.0));
	AssertTrue("one freeze long ago", Freeze_GroupOver(1, 100.0, 900.0));
}

void Test_Beyond()
{
	AssertEq("normal speed", Freeze_Beyond(150, 0.015, 1.0), 150);
	AssertEq("a slow frame at 0.1", Freeze_Beyond(150, 0.015, 0.1), 15);
	AssertEq("a freeze in slow motion", Freeze_Beyond(400, 0.015, 0.1), 265);
	AssertEq("never below 0", Freeze_Beyond(100, 0.015, 0.1), 0);
	AssertEq("fast motion", Freeze_Beyond(150, 0.015, 2.0), 150);
	AssertEq("no speed set", Freeze_Beyond(150, 0.015, 0.0), 150);
}

void Test_Before()
{
	char text[64];
	Freeze_Before("wave start", 0.26, text, sizeof(text));
	AssertStrEq("an event just before", text, "wave start 0.3 s before");
	Freeze_Before("wave start", 6.0, text, sizeof(text));
	AssertStrEq("too long ago", text, "nothing noted");
	Freeze_Before("", 1.0, text, sizeof(text));
	AssertStrEq("no event on this map", text, "nothing noted");
}

void Test_Parts()
{
	char text[128];
	Freeze_Parts(170, 30, 140, text, sizeof(text));
	AssertStrEq("a round start", text, ": 30 ms until the first new entity, 110 until the round start event, 30 after it");
	Freeze_Parts(170, -1, 140, text, sizeof(text));
	AssertStrEq("no new entity before it", text, ": 140 ms until the first new entity, 0 until the round start event, 30 after it");
	Freeze_Parts(170, 30, -1, text, sizeof(text));
	AssertStrEq("no round start in this frame", text, "");
}
