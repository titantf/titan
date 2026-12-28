// Tests of how titan-mvm shortens an on-screen text that TF2 would refuse (titan-mvm/hud-long-pure.sp, #3504).
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/fit>

#include "harness.sp"
#include "../titan-mvm/hud-long-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm long HUD texts",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/hud-long-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-hud-long");
	Tests_Run("whole lines", Test_Lines);
	Tests_Run("one long line", Test_One);
	Tests_End();
}

void Test_Lines()
{
	char text[64] = "Jarate: 10%\nMilk: 20%\n";
	AssertEq("a text that fits: nothing left out", HudLong_Cut(text, sizeof(text), 22), 0);
	AssertEq("and not changed", strlen(text), 22);

	text = "Jarate: 10%\nMilk: 20%\n";
	AssertEq("only the last line break too long", HudLong_Cut(text, sizeof(text), 21), 0);
	AssertStrEq("both lines stay", text, "Jarate: 10%\nMilk: 20%");

	text = "Jarate: 10%\nMilk: 20%\n";
	AssertEq("one byte too long", HudLong_Cut(text, sizeof(text), 20), 1);
	AssertStrEq("the first line stays", text, "Jarate: 10%");

	text = "A: 1%\nB: 2%\nC: 3%\nD: 4%\n";
	AssertEq("two lines left out", HudLong_Cut(text, sizeof(text), 13), 2);
	AssertStrEq("two lines stay", text, "A: 1%\nB: 2%");
}

void Test_One()
{
	char text[64] = "A very long name: 100%\n";
	AssertEq("no line is left out", HudLong_Cut(text, sizeof(text), 10), 0);
	AssertEq("it is cut", strlen(text), 10);

	text = "żżżżżż";
	HudLong_Cut(text, sizeof(text), 5);
	AssertStrEq("at a whole character", text, "żż");
}
