// Tests of titan-hud's pure text logic (titan-hud/pure.sp): level progression,
// ranks, the AFK line, the level bar, the spectator block and the right panel
// composition. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-hud/pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-hud",
	author = "Titan",
	description = "SourceMod tests of titan-hud/pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-hud");
	Tests_Run("Hud_Progression", Test_Progression);
	Tests_Run("Hud_AppendRank", Test_AppendRank);
	Tests_Run("Hud_FormatIdle", Test_FormatIdle);
	Tests_Run("Level_FormatBar", Test_LevelBar);
	Tests_Run("Panel_FormatSpectators", Test_Spectators);
	Tests_Run("Panel_Find", Test_PanelFind);
	Tests_Run("Panel_AppendLines", Test_PanelAppend);
	Tests_End();
}

void Test_Progression()
{
	int current, span;
	Hud_Progression(1500, current, span);
	AssertEq("early current", current, 500);
	AssertEq("early span", span, 1000);
	Hud_Progression(25000, current, span);
	AssertEq("25,000 current", current, 0);
	AssertEq("25,000 span", span, 1000);
	Hud_Progression(70000, current, span);
	AssertEq("later current", current, 5000);
	AssertEq("later span", span, 20000);
}

void Test_AppendRank()
{
	char ranks[64];
	Hud_AppendRank(ranks, sizeof(ranks), "Hero");
	AssertStrEq("first rank", ranks, "Hero");
	Hud_AppendRank(ranks, sizeof(ranks), "Mapper");
	AssertStrEq("second rank", ranks, "Hero, Mapper");
}

void Test_FormatIdle()
{
	char text[72];
	Hud_FormatIdle(30, text, sizeof(text));
	AssertStrEq("seconds", text, "AFK for 30 secs");
	Hud_FormatIdle(60, text, sizeof(text));
	AssertStrEq("one minute is still seconds", text, "AFK for 60 secs");
	Hud_FormatIdle(120, text, sizeof(text));
	AssertStrEq("minutes", text, "AFK for 2 mins");
	Hud_FormatIdle(3660, text, sizeof(text));
	AssertStrEq("61 minutes", text, "AFK for 61 mins");
	Hud_FormatIdle(3720, text, sizeof(text));
	AssertStrEq("one hour", text, "AFK for 1 hour 2 mins");
	Hud_FormatIdle(7200, text, sizeof(text));
	AssertStrEq("two hours", text, "AFK for 2 hours 0 min");
}

/** "<current> " + `filled` bar cells + two spaces per empty cell. */
static void ExpectedBar(const char[] current, int filled, char[] out, int maxlen)
{
	Format(out, maxlen, "%s ", current);
	for (int i = 0; i < 10; i++)
	{
		StrCat(out, maxlen, i < filled ? "▬" : "  ");
	}
}

void Test_LevelBar()
{
	char bar[256], expected[256];
	Level_FormatBar("500", 50.0, bar, sizeof(bar));
	ExpectedBar("500", 6, expected, sizeof(expected));
	AssertStrEq("half (cells 0 to 50 filled)", bar, expected);
	Level_FormatBar("0", 0.0, bar, sizeof(bar));
	ExpectedBar("0", 1, expected, sizeof(expected));
	AssertStrEq("empty level shows one cell", bar, expected);
	Level_FormatBar("999", 100.0, bar, sizeof(bar));
	ExpectedBar("999", 10, expected, sizeof(expected));
	AssertStrEq("full", bar, expected);
	Level_FormatBar("12", 9.9, bar, sizeof(bar));
	ExpectedBar("12", 1, expected, sizeof(expected));
	AssertStrEq("just below the second cell", bar, expected);
}

void Test_Spectators()
{
	char out[256];
	Panel_FormatSpectators(0, "", true, 1, out, sizeof(out));
	AssertStrEq("nobody", out, "");
	Panel_FormatSpectators(1, "Bob\n", true, 1, out, sizeof(out));
	AssertStrEq("alive, list", out, "1 Spectator\nBob\n \n");
	Panel_FormatSpectators(2, "A\nB\n", true, 2, out, sizeof(out));
	AssertStrEq("alive, count only", out, "2 Spectators \n");
	Panel_FormatSpectators(2, "A\nB\n", false, 1, out, sizeof(out));
	AssertStrEq("spectating, list", out, "2 Spectating\nA\nB\n \n");
	Panel_FormatSpectators(3, "", false, 2, out, sizeof(out));
	AssertStrEq("spectating, count only", out, "3 Spectating \n");
}

static void PushLine(ArrayList lines, int order, const char[] owner, const char[] text)
{
	PanelLine line;
	line.order = order;
	strcopy(line.owner, sizeof(line.owner), owner);
	strcopy(line.text, sizeof(line.text), text);
	lines.PushArray(line, sizeof(line));
}

static ArrayList SampleLines()
{
	ArrayList lines = new ArrayList(sizeof(PanelLine));
	PushLine(lines, 200, "challenges", "C\n");
	PushLine(lines, 100, "zeta", "Z\n");
	PushLine(lines, 100, "alpha", "A\n");
	PushLine(lines, 120, "empty", "");
	return lines;
}

void Test_PanelFind()
{
	ArrayList lines = SampleLines();
	AssertEq("owner and order", Panel_Find(lines, "zeta", 100), 1);
	AssertEq("same owner, other order", Panel_Find(lines, "zeta", 200), -1);
	AssertEq("unknown owner", Panel_Find(lines, "nobody", 100), -1);
	delete lines;
}

void Test_PanelAppend()
{
	char text[1024];
	ArrayList lines = SampleLines();

	text[0] = '\0';
	Panel_AppendLines(lines, "1 Spectator \n", text, sizeof(text));
	AssertStrEq("ordered, spectators before order > 150", text, "A\nZ\n1 Spectator \nC\n");

	text[0] = '\0';
	Panel_AppendLines(lines, "", text, sizeof(text));
	AssertStrEq("no spectators", text, "A\nZ\nC\n");

	PanelLine first;
	lines.GetArray(0, first, sizeof(first));
	AssertEq("the owner list keeps its order", first.order, 200);

	strcopy(text, sizeof(text), "stuck\n");
	Panel_AppendLines(null, "S\n", text, sizeof(text));
	AssertStrEq("no lines: spectators after the prefix", text, "stuck\nS\n");

	ArrayList early = new ArrayList(sizeof(PanelLine));
	PushLine(early, 10, "missions", "M\n");
	text[0] = '\0';
	Panel_AppendLines(early, "S\n", text, sizeof(text));
	AssertStrEq("spectators last when every line is early", text, "M\nS\n");
	delete early;
	delete lines;
}
