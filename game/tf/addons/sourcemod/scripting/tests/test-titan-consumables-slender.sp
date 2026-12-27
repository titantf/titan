// Tests of titan-consumables/slender_pure.sp (#2742, #2743, #2744): which items a player's state in a Slender round stops.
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
	Tests_End();
}

static void Expect(const char[] text, SlenderItem item, bool ghost, bool proxy, bool escaped, SlenderStop wanted)
{
	AssertEq(text, view_as<int>(Slender_Stops(item, ghost, proxy, escaped)), view_as<int>(wanted));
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
