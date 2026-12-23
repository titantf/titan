// Tests of the text and timing of titan-revives' HUD box
// (titan-revives/box_pure.sp, #1438). Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/utf8>

#include "harness.sp"
#include "../titan-revives/box_pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-revives",
	author = "Titan",
	description = "SourceMod tests of titan-revives/box_pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-revives");
	Tests_Run("Box_Text", Test_Text);
	Tests_Run("Box_EndText", Test_EndText);
	Tests_Run("Box_Due", Test_Due);
	Tests_End();
}

void Test_Text()
{
	char text[REVIVE_BOX_LEN];
	Box_Text("Scout", 0, 40, 75, text, sizeof(text));
	AssertStrEq("alone", text, "Reviving Scout  40 / 75");
	Box_Text("Scout", 1, 40, 75, text, sizeof(text));
	AssertStrEq("one other", text, "Reviving Scout with 1 other merc  40 / 75");
	Box_Text("Scout", 3, 40, 75, text, sizeof(text));
	AssertStrEq("more", text, "Reviving Scout with 3 other mercs  40 / 75");
	Box_Text("Scout", 0, 80, 75, text, sizeof(text));
	AssertStrEq("never over the top", text, "Reviving Scout  75 / 75");
	Box_Text("Scout", 0, -5, 75, text, sizeof(text));
	AssertStrEq("never under zero", text, "Reviving Scout  0 / 75");
	Box_Text("%attack%", 0, 1, 75, text, sizeof(text));
	AssertEq("no key bind in a name", StrContains(text, "%"), -1);
	// 31 bytes is the longest name TF2 keeps; every % grows to 3 bytes.
	Box_Text("%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%", 99, 1000, 1000, text, sizeof(text));
	AssertTrue("the health fits behind the longest name", StrContains(text, "1000 / 1000") > 0);
}

void Test_EndText()
{
	char text[REVIVE_BOX_LEN];
	Box_EndText("Scout", true, text, sizeof(text));
	AssertStrEq("revived", text, "Revive over: Scout is back up");
	Box_EndText("Scout", false, text, sizeof(text));
	AssertStrEq("stepped away", text, "Stopped reviving Scout");
	Box_EndText("100%", false, text, sizeof(text));
	AssertEq("no percent sign", StrContains(text, "%"), -1);
}

void Test_Due()
{
	AssertFalse("not every tick", Box_Due(0.25, true));
	AssertTrue("every second tick", Box_Due(0.5, true));
	AssertFalse("the same text waits", Box_Due(1.0, false));
	AssertTrue("but goes again before TF2 hides it", Box_Due(2.0, false));
}
