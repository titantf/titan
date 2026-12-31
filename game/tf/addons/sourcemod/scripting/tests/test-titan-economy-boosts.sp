// Tests of the text of the server's boost level and of when a new level is told
// (titan-economy/boosts-server-pure.sp, #6311). Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/wrap>

#include "harness.sp"
#include "../titan-economy/boosts-server-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-economy server boosts",
	author = "Titan",
	description = "SourceMod tests of titan-economy/boosts-server-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-economy-boosts");
	Tests_Run("Boosts_RiseShown", Test_RiseShown);
	Tests_Run("Boosts_LevelLine", Test_LevelLine);
	Tests_Run("the text of a level in the middle", Test_TextMiddle);
	Tests_Run("the text without a level", Test_TextNone);
	Tests_Run("the text of the highest level", Test_TextHighest);
	Tests_End();
}

void Test_RiseShown()
{
	AssertTrue("up while the map runs", Boosts_RiseShown(1, 2, false, 300.0));
	AssertTrue("the first level", Boosts_RiseShown(0, 1, false, 300.0));
	AssertTrue("up soon after the load", Boosts_RiseShown(1, 2, false, 10.0));
	AssertFalse("found on the first load of a map", Boosts_RiseShown(1, 2, true, 3.0));
	AssertTrue("the first answer of a map that has run for long", Boosts_RiseShown(1, 2, true, 300.0));
	AssertFalse("down", Boosts_RiseShown(2, 1, false, 300.0));
	AssertFalse("away", Boosts_RiseShown(1, 0, false, 300.0));
	AssertFalse("the same", Boosts_RiseShown(2, 2, false, 300.0));
	AssertFalse("not known before", Boosts_RiseShown(-1, 2, false, 300.0));
}

void Test_LevelLine()
{
	char text[64];
	Boosts_LevelLine(2, 5, text, sizeof(text));
	AssertStrEq("a level", text, "Level 2 (5 boosts)\n");
	Boosts_LevelLine(1, 1, text, sizeof(text));
	AssertStrEq("one boost", text, "Level 1 (1 boost)\n");
	Boosts_LevelLine(0, 0, text, sizeof(text));
	AssertStrEq("no level", text, "No level yet (0 boosts)\n");
}

void Test_TextMiddle()
{
	char text[512];
	Boosts_LevelLine(2, 5, text, sizeof(text));
	Boosts_AddXpLine("1d 23h", text, sizeof(text));
	Boosts_AddPerk("First perk", text, sizeof(text));
	Boosts_AddPerk("", text, sizeof(text));
	Boosts_AddPerk("100% second perk", text, sizeof(text));
	Boosts_AddNextLine(3, 3, text, sizeof(text));
	Boosts_AddPerk("Next perk", text, sizeof(text));
	Titan_WrapText(text, text, sizeof(text));
	AssertStrEq("an empty line between the parts", text,
		"Level 2 (5 boosts)\nExtra XP: 1d 23h left\n ⤷ First perk\n ⤷ 100% second perk\n \n3 more boosts for Level 3:\n ⤷ Next perk");
}

void Test_TextNone()
{
	char text[512];
	Boosts_LevelLine(0, 0, text, sizeof(text));
	Boosts_AddNextLine(1, 1, text, sizeof(text));
	Boosts_AddPerk("Next perk", text, sizeof(text));
	Titan_WrapText(text, text, sizeof(text));
	AssertStrEq("only the next level", text, "No level yet (0 boosts)\n \n1 more boost for Level 1:\n ⤷ Next perk");
}

void Test_TextHighest()
{
	char text[512];
	Boosts_LevelLine(3, 8, text, sizeof(text));
	Boosts_AddXpLine("", text, sizeof(text));
	Boosts_AddPerk("First perk", text, sizeof(text));
	Titan_WrapText(text, text, sizeof(text));
	AssertStrEq("no next level", text,
		"Level 3 (8 boosts)\nExtra XP: over until a new boost\n ⤷ First perk");
}
