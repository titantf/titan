// Tests of the lost trail rules (titan-plus/lost_pure.sp, #1817): which values need Titan+, what a random
// pick may take, how players without Titan+ share the point limit and how many effects fit on one player
// (#4622); and of the names of the presets
// (titan-plus/lost_presets_pure.sp, #374); of how a typed colour is read (titan-plus/color_pure.sp, #1915); and of
// when the Titan+ trail is drawn again (titan-plus/trail_pure.sp, #4889).
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-plus/color_pure.sp"
#include "../titan-plus/lost_pure.sp"
#include "../titan-plus/lost_presets_pure.sp"
#include "../titan-plus/trail_pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-plus",
	author = "Titan",
	description = "SourceMod tests of titan-plus/color_pure.sp, lost_pure.sp, lost_presets_pure.sp and trail_pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-plus");
	Tests_Run("particle points", Test_Particles);
	Tests_Run("the special point", Test_Special);
	Tests_Run("random picks", Test_Roll);
	Tests_Run("the point limit", Test_Share);
	Tests_Run("the limit of one player", Test_Room);
	Tests_Run("preset names", Test_PresetName);
	Tests_Run("long preset names", Test_PresetNameLength);
	Tests_Run("a typed colour", Test_Color);
	Tests_Run("what is no colour", Test_NoColor);
	Tests_Run("when the trail is drawn again", Test_Trail);
	Tests_End();
}

void Test_Trail()
{
	AssertFalse("no trail", Trail_Differs(0, "", 0, ""));
	AssertFalse("the same trail", Trail_Differs(2, "FF8800", 2, "ff8800"));
	AssertTrue("Titan+ ended", Trail_Differs(0, "FF8800", 2, "FF8800"));
	AssertFalse("it ended before, the saved colour stays", Trail_Differs(0, "FF8800", 0, ""));
	AssertTrue("Titan+ started", Trail_Differs(2, "FF8800", 0, ""));
	AssertTrue("another type", Trail_Differs(1, "FF8800", 2, "FF8800"));
	AssertTrue("another colour", Trail_Differs(2, "00FF00", 2, "FF8800"));
	AssertTrue("back to white", Trail_Differs(2, "", 2, "FF8800"));
}

void Test_Particles()
{
	// A list of 10 effects, taunt effects from 6 on.
	AssertFalse("off", Lost_ValueNeedsPlus(false, "", -1, 6));
	AssertFalse("random", Lost_ValueNeedsPlus(false, "Random", -1, 6));
	AssertFalse("the first hat effect", Lost_ValueNeedsPlus(false, "superrare_burning1", 0, 6));
	AssertFalse("the last hat effect", Lost_ValueNeedsPlus(false, "superrare_burning2", 5, 6));
	AssertTrue("the first taunt effect", Lost_ValueNeedsPlus(false, "utaunt_disco_party", 6, 6));
	AssertTrue("the last taunt effect", Lost_ValueNeedsPlus(false, "utaunt_beams_yellow", 9, 6));
	AssertTrue("a value that is not in the list", Lost_ValueNeedsPlus(false, "explosion_nuke", -1, 6));
}

void Test_Special()
{
	AssertFalse("off", Lost_ValueNeedsPlus(true, "", -1, 6));
	AssertTrue("random", Lost_ValueNeedsPlus(true, "Random", -1, 6));
	AssertTrue("an effect", Lost_ValueNeedsPlus(true, "3253", -1, 6));
}

void Test_Roll()
{
	AssertEq("without Titan+: hat effects only", Lost_RollSize(false, 6, 10), 6);
	AssertEq("with Titan+: the whole list", Lost_RollSize(true, 6, 10), 10);
}

void Test_Share()
{
	AssertEq("one wearer", Lost_PointShare(100, 1), 6);
	AssertEq("16 wearers have all six", Lost_PointShare(100, 16), 6);
	AssertEq("17 wearers", Lost_PointShare(100, 17), 5);
	AssertEq("20 wearers", Lost_PointShare(100, 20), 5);
	AssertEq("21 wearers", Lost_PointShare(100, 21), 4);
	AssertEq("32 wearers", Lost_PointShare(100, 32), 3);
	AssertEq("never less than one", Lost_PointShare(10, 32), 1);
	AssertEq("0 is no limit", Lost_PointShare(0, 32), 6);
	int over = 0;
	for (int wearers = 1; wearers <= 100; wearers++)
	{
		over += Lost_PointShare(100, wearers) * wearers > 100 ? 1 : 0;
	}
	AssertEq("never over the limit with up to 100 wearers", over, 0);
}

void Test_Room()
{
	AssertEq("no Unusual items: all seven", Lost_PlayerRoom(8, 0), 7);
	AssertEq("one Unusual hat: still all seven", Lost_PlayerRoom(8, 1), 7);
	AssertEq("two items: one point is left out", Lost_PlayerRoom(8, 2), 6);
	AssertEq("three hats and a weapon", Lost_PlayerRoom(8, 4), 4);
	AssertEq("the items fill it", Lost_PlayerRoom(8, 8), 0);
	AssertEq("never less than none", Lost_PlayerRoom(8, 12), 0);
	AssertEq("0 is no limit", Lost_PlayerRoom(0, 12), 7);
	int over = 0;
	for (int items = 0; items <= 8; items++)
	{
		over += Lost_PlayerRoom(8, items) + items > 8 ? 1 : 0;
	}
	AssertEq("never over the limit", over, 0);
}

void Test_PresetName()
{
	char name[LOST_PRESET_NAME_LEN];
	AssertTrue("a name", Lost_CleanPresetName("Red setup", name, sizeof(name)));
	AssertStrEq("stays as it is", name, "Red setup");
	Lost_CleanPresetName("  Red \t  setup  ", name, sizeof(name));
	AssertStrEq("single spaces, none at the ends", name, "Red setup");
	Lost_CleanPresetName("\x07FF0000Red\x01", name, sizeof(name));
	AssertStrEq("no colour codes", name, "FF0000Red");
	AssertFalse("nothing visible", Lost_CleanPresetName(" \x03 \x01", name, sizeof(name)));
	AssertStrEq("is empty", name, "");
	AssertFalse("empty", Lost_CleanPresetName("", name, sizeof(name)));
}

void Test_PresetNameLength()
{
	char typed[256], want[256], name[LOST_PRESET_NAME_LEN];
	for (int i = 0; i < LOST_PRESET_NAME_MAX + 6; i++)
	{
		StrCat(typed, sizeof(typed), "🔥");
		if (i < LOST_PRESET_NAME_MAX)
		{
			StrCat(want, sizeof(want), "🔥");
		}
	}
	Lost_CleanPresetName(typed, name, sizeof(name));
	AssertStrEq("counts characters, not bytes", name, want);
	char small[8];
	Lost_CleanPresetName(typed, small, sizeof(small));
	AssertStrEq("a small buffer has whole characters", small, "🔥");
	Lost_CleanPresetName("12345678901234567890123 tail", name, sizeof(name));
	AssertStrEq("no space at the cut", name, "12345678901234567890123");
}

void Test_Color()
{
	char hex[12];
	AssertTrue("six digits", Color_Read("FF69B4", hex, sizeof(hex), false));
	AssertStrEq("stay as they are", hex, "FF69B4");
	AssertTrue("a # in front", Color_Read("#ff69b4", hex, sizeof(hex), false));
	AssertStrEq("is left out", hex, "ff69b4");
	AssertTrue("eight digits for the target HUD", Color_Read("#FF69B480", hex, sizeof(hex), true));
	AssertStrEq("with the opacity", hex, "FF69B480");
	AssertTrue("reset", Color_Read("Reset", hex, sizeof(hex), false));
	AssertStrEq("is the default", hex, "");
}

void Test_NoColor()
{
	char hex[12];
	AssertFalse("nothing typed", Color_Read("", hex, sizeof(hex), true));
	AssertFalse("only a #", Color_Read("#", hex, sizeof(hex), true));
	AssertFalse("three digits", Color_Read("F0F", hex, sizeof(hex), true));
	AssertFalse("seven digits", Color_Read("FF69B48", hex, sizeof(hex), true));
	AssertFalse("eight digits of another colour", Color_Read("FF69B480", hex, sizeof(hex), false));
	AssertFalse("a letter that is no digit", Color_Read("GG69B4", hex, sizeof(hex), false));
	AssertFalse("two #", Color_Read("##F69B4", hex, sizeof(hex), false));
	AssertFalse("a name", Color_Read("pink", hex, sizeof(hex), false));
	AssertStrEq("and gives none", hex, "");
}
