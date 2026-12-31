// Tests of titan-consumables/slender_pure.sp (#2742, #2743, #2744, #3261, #3262): which items a player's state in a Slender round stops,
// and when an item has set the next round.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-consumables/slender_pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: consumables in Slender Fortress",
	author = "Titan",
	description = "SourceMod tests of titan-consumables/slender_pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-consumables-slender");
	Tests_Run("A player in the round or in the pool", Test_Plain);
	Tests_Run("A ghost", Test_Ghost);
	Tests_Run("A proxy", Test_Proxy);
	Tests_Run("Who escaped", Test_Escaped);
	Tests_Run("The Reanimator", Test_Reanimator);
	Tests_Run("In the death cam", Test_DeathCam);
	Tests_Run("The inflatables", Test_Size);
	Tests_Run("The next round: Dr. Trager", Test_NextTrager);
	Tests_Run("The next round: a Special Round", Test_NextSpecial);
	Tests_Run("The Escape Ticket of the last player", Test_EscapeLoses);
	Tests_Run("The Escape Ticket of who is alone with bots", Test_AloneWaits);
	Tests_End();
}

static void Expect(const char[] text, SlenderItem item, bool ghost, bool proxy, bool escaped, SlenderStop wanted,
	bool deathCam = false, bool inRound = false)
{
	AssertEq(text, view_as<int>(Slender_Stops(item, ghost, proxy, escaped, deathCam, inRound)), view_as<int>(wanted));
}

public void Test_Plain()
{
	Expect("any other item: none of them", SlenderItem_Other, false, false, false, SlenderStop_None);
	Expect("an item that works where its user stands: none of them", SlenderItem_Place, false, false, false, SlenderStop_None);
	Expect("the Space Warp: none of them", SlenderItem_Warp, false, false, false, SlenderStop_None);
}

public void Test_Ghost()
{
	Expect("any other item: ghost", SlenderItem_Other, true, false, false, SlenderStop_None);
	Expect("an item that works where its user stands: ghost", SlenderItem_Place, true, false, false, SlenderStop_Ghost);
	Expect("the Space Warp: ghost", SlenderItem_Warp, true, false, false, SlenderStop_Ghost);
	Expect("an item that works where its user stands: ghost and escaped", SlenderItem_Place, true, false, true, SlenderStop_Ghost);
	Expect("the Space Warp: ghost and escaped", SlenderItem_Warp, true, false, true, SlenderStop_Ghost);
}

public void Test_Proxy()
{
	Expect("any other item: proxy", SlenderItem_Other, false, true, false, SlenderStop_None);
	Expect("an item that works where its user stands: proxy", SlenderItem_Place, false, true, false, SlenderStop_None);
	Expect("the Space Warp: proxy", SlenderItem_Warp, false, true, false, SlenderStop_Proxy);
}

public void Test_Escaped()
{
	Expect("any other item: escaped", SlenderItem_Other, false, false, true, SlenderStop_None);
	Expect("an item that works where its user stands: escaped", SlenderItem_Place, false, false, true, SlenderStop_None);
	Expect("the Space Warp: escaped", SlenderItem_Warp, false, false, true, SlenderStop_Escaped);
}

public void Test_Reanimator()
{
	Expect("the Reanimator: none of them", SlenderItem_Reanimator, false, false, false, SlenderStop_Caught);
	Expect("the Reanimator: ghost", SlenderItem_Reanimator, true, false, false, SlenderStop_Caught);
	Expect("the Reanimator: proxy", SlenderItem_Reanimator, false, true, false, SlenderStop_Caught);
	Expect("the Reanimator: escaped", SlenderItem_Reanimator, false, false, true, SlenderStop_Caught);
}

public void Test_DeathCam()
{
	Expect("any other item: caught", SlenderItem_Other, false, false, false, SlenderStop_None, true, true);
	Expect("an item that works where its user stands: caught", SlenderItem_Place, false, false, false, SlenderStop_DeathCam, true, true);
	Expect("the Space Warp: caught", SlenderItem_Warp, false, false, false, SlenderStop_DeathCam, true, true);
	Expect("the Reanimator: caught", SlenderItem_Reanimator, false, false, false, SlenderStop_Caught, true, true);
	Expect("the Space Warp: in the round, not caught", SlenderItem_Warp, false, false, false, SlenderStop_None, false, true);
	Expect("an item that works where its user stands: in the round, not caught", SlenderItem_Place, false, false, false, SlenderStop_None, false, true);
}

public void Test_Size()
{
	Expect("an inflatable: waits", SlenderItem_Size, false, false, false, SlenderStop_None);
	Expect("an inflatable: in the round", SlenderItem_Size, false, false, false, SlenderStop_Size, false, true);
	Expect("an inflatable: ghost", SlenderItem_Size, true, false, false, SlenderStop_Size);
	Expect("an inflatable: proxy", SlenderItem_Size, false, true, false, SlenderStop_Size);
	Expect("an inflatable: escaped", SlenderItem_Size, false, false, true, SlenderStop_Size, false, true);
}

public void Test_NextTrager()
{
	AssertTrue("the ticket set him", Slender_NextRoundSet(false, TRAGER_PROFILE));
	AssertTrue("written in another case", Slender_NextRoundSet(false, "DrTrager"));
	AssertFalse("the mode took him", Slender_NextRoundSet(false, ""));
	AssertFalse("another boss", Slender_NextRoundSet(false, "slenderman"));
	AssertFalse("a special round is not him", Slender_NextRoundSet(false, "1"));
}

public void Test_NextSpecial()
{
	AssertTrue("the item set it", Slender_NextRoundSet(true, "1"));
	AssertFalse("the mode took it", Slender_NextRoundSet(true, "-1"));
	AssertFalse("no special round", Slender_NextRoundSet(true, "0"));
	AssertFalse("empty", Slender_NextRoundSet(true, ""));
}

public void Test_EscapeLoses()
{
	AssertTrue("no exit and nobody else: a sure loss", Slender_EscapeLoses(false, 0));
	AssertFalse("no exit, another one can find the pages", Slender_EscapeLoses(false, 1));
	AssertFalse("an exit: out is a win", Slender_EscapeLoses(true, 0));
	AssertFalse("an exit and others", Slender_EscapeLoses(true, 3));
}

static void Alone(const char[] text, int players, float seconds, int pages, bool found, SlenderAlone wanted)
{
	AssertEq(text, view_as<int>(Slender_AloneWaits(players, seconds, pages, found)), view_as<int>(wanted));
}

public void Test_AloneWaits()
{
	Alone("the round just began", 0, 0.0, 8, false, SlenderAlone_Both);
	Alone("a page before the minute is over", 0, 59.9, 8, true, SlenderAlone_Time);
	Alone("a minute without a page", 0, 60.0, 8, false, SlenderAlone_Page);
	Alone("a minute and a page", 0, 60.0, 8, true, SlenderAlone_No);
	Alone("no pages on this map: too early", 0, 59.9, 0, false, SlenderAlone_Time);
	Alone("no pages on this map: a minute", 0, 60.0, 0, false, SlenderAlone_No);
	Alone("a second real player, at once", 1, 0.0, 8, false, SlenderAlone_No);
}
