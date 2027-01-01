// Tests of the way search of titan-mvm's Machine Attacks guide (titan-mvm/guide-way.sp, #5448) on the nav mesh of the map
// that runs: a way through places that are closed is found, and the mesh is the same afterwards. Run by
// .github/workflows/plugin-tests.yml.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>

#include "harness.sp"
#include "../titan-mvm/guide-way.sp"

#define TRIES 20

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm guide way",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/guide-way.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

// The goal is the control point, the start an area far from it with a way to it. TT_Close closes both and an area on the way.
static const char TEST_SCRIPT[] =
	"ttFrom <- null\n"
... "ttTo <- null\n"
... "ttMiddle <- null\n"
... "function TT_Pick() {\n"
... "	local point = Entities.FindByClassname(null, \"team_control_point\"), all = {}\n"
... "	NavMesh.GetAllAreas(all)\n"
... "	ttTo = NavMesh.GetNearestNavArea(point.GetOrigin(), 1000.0, false, false)\n"
... "	foreach (c in all) {\n"
... "		local t = {}\n"
... "		if ((c.GetCenter() - ttTo.GetCenter()).Length() < 1500 || c.IsBlocked(2, false)) continue\n"
... "		if (!NavMesh.GetNavAreasFromBuildPath(c, ttTo, ttTo.GetCenter(), 0.0, 2, false, t) || t.len() < 8) continue\n"
... "		ttFrom = c\n"
... "		ttMiddle = t[\"area\" + t.len() / 2]\n"
... "		break\n"
... "	}\n"
... "	TG_Send(\"tgw \" + (ttFrom == null ? 0 : 1) + \" \" + all.len() + \" 0\")\n"
... "}\n"
... "function TT_Close() { foreach (c in [ttFrom, ttMiddle, ttTo]) c.SetAttributeTF(1) }\n"
... "function TT_Plain(ignore) {\n"
... "	local t = {}\n"
... "	local found = NavMesh.GetNavAreasFromBuildPath(ttFrom, ttTo, ttTo.GetCenter(), 0.0, 2, ignore, t)\n"
... "	TG_Send(\"tgw \" + (found ? 1 : 0) + \" 0 0\")\n"
... "}\n"
... "function TT_Go() {\n"
... "	local s = ttFrom.GetCenter(), g = ttTo.GetCenter()\n"
... "	TG_Path(s.x, s.y, s.z, g.x, g.y, g.z, 2, 32)\n"
... "}\n"
... "function TT_Floor(up) {\n"
... "	local p = ttTo.GetCenter() + Vector(0, 0, up), a = TG_Area(p)\n"
... "	TG_Send(\"tgw \" + (a == null ? 0 : 1) + \" \" + (a != null && a.GetZ(p) > p.z + 200 ? 1 : 0) + \" 0\")\n"
... "}\n"
... "function TT_State() {\n"
... "	local all = {}, closed = 0, free = 0\n"
... "	NavMesh.GetAllAreas(all)\n"
... "	foreach (c in all) {\n"
... "		if (c.IsBlocked(2, false)) closed++\n"
... "		if (c.HasAttributeTF(1073741824)) free++\n"
... "	}\n"
... "	TG_Send(\"tgw \" + closed + \" \" + free + \" 0\")\n"
... "}\n";

static int s_iScript;
static char s_sReply[1200];
static int s_iFirst, s_iLength, s_iShut; // the first three numbers of the last answer

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-guide-way");
	Tests_Run("the script runs", Test_Script);
	Tests_Run("a floor without a nav mesh", Test_Floor);
	Tests_Run("a way with nothing closed", Test_Open);
	Tests_Run("a way through closed places", Test_Closed);
	Tests_End();
}

public Action OnReply(Event event, const char[] name, bool dontBroadcast)
{
	event.GetString("text", s_sReply, sizeof(s_sReply));
	return Plugin_Handled;
}

void Ask(const char[] code)
{
	s_sReply[0] = '\0';
	SetVariantString(code);
	AcceptEntityInput(s_iScript, "RunScriptCode");
	int at = 4;
	s_iFirst = s_iLength = s_iShut = -1;
	if (strncmp(s_sReply, "tgw ", 4) == 0)
	{
		at += StringToIntEx(s_sReply[at], s_iFirst);
		at += StringToIntEx(s_sReply[at], s_iLength);
		StringToIntEx(s_sReply[at], s_iShut);
	}
}

void Test_Script()
{
	AssertTrue("the event is there", HookEventEx("hltv_message", OnReply, EventHookMode_Pre));
	s_iScript = CreateEntityByName("logic_script");
	AssertTrue("the entity is there", s_iScript > MaxClients);
	DispatchSpawn(s_iScript);
	Ask("tgEvent <- \"hltv_message\"");
	Ask(GUIDE_WAY_SCRIPT);
	Ask(TEST_SCRIPT);
	Ask("TT_Pick()");
	PrintToServer("guide way: %d areas", s_iLength);
	AssertEq("a start and a goal on this map", s_iFirst, 1);
}

/** A goal high over the ground has a way, a place far under the nearest area is another floor. */
void Test_Floor()
{
	Ask("TT_Floor(0)");
	AssertEq("on the ground", s_iFirst, 1);
	Ask("TT_Floor(350)");
	AssertEq("over the ground", s_iFirst, 1);
	Ask("TT_Floor(-450)");
	AssertTrue("under the ground: an answer", s_iFirst >= 0);
	AssertEq("under the ground: not the floor above", s_iLength, 0);
}

void Test_Open()
{
	Ask("TT_Go()");
	PrintToServer("guide way: open, %s", s_sReply);
	AssertTrue("points", s_iFirst > 1);
	AssertTrue("a length", s_iLength >= 1400);
	AssertEq("nothing on it is closed", s_iShut, 0);
}

void Test_Closed()
{
	Ask("TT_Close()");
	Ask("TT_State()");
	int closed = s_iFirst;
	AssertTrue("three areas are closed", closed >= 3);
	AssertEq("no area is unblockable", s_iLength, 0);
	Ask("TT_Plain(false)");
	AssertEq("the game finds no way", s_iFirst, 0);
	Ask("TT_Plain(true)");
	AssertEq("also not without the nav blockers", s_iFirst, 0);
	float start = GetEngineTime();
	for (int i = 0; i < TRIES; i++)
	{
		Ask("TT_Go()");
	}
	PrintToServer("guide way: closed, %.2f ms each, %s", (GetEngineTime() - start) * 1000.0 / float(TRIES), s_sReply);
	AssertTrue("the guide finds one", s_iFirst > 1);
	AssertEq("and says that a part is closed", s_iShut, 1);
	Ask("TT_State()");
	AssertEq("as many areas are closed as before", s_iFirst, closed);
	AssertEq("no area stays unblockable", s_iLength, 0);
}
