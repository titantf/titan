// Tests of the server name and sv_tags (titan-server/names.sp, #982), with the
// boost level of the server in the name (#6311). Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-server/names.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server names",
	author = "Titan",
	description = "SourceMod tests of titan-server/names.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server-names");
	Tests_Run("Names_Format one format, the server's region", Test_NamesFormat);
	Tests_Run("Names_Format the boost level", Test_NamesLevel);
	Tests_Run("Names_Format the level goes up, down and away", Test_NamesLevelChange);
	Tests_Run("Names_Split region and mode", Test_NamesSplit);
	Tests_Run("Names_Split without the level", Test_NamesSplitLevel);
	Tests_Run("Names_CleanTags glued, repeated and sandbox tags", Test_NamesTags);
	Tests_End();
}

static void Check(const char[] what, const char[] hostname, const char[] region, int level, const char[] want)
{
	char name[256];
	Names_Format(hostname, region, level, name, sizeof(name));
	AssertStrEq(what, name, want);
}

void Test_NamesFormat()
{
	Check("map config region swapped for the server's", "titan.tf HK - Turbine x1000", "US", 0, "titan.tf US | Turbine x1000");
	Check("place code (titan_place, #1138) over the region", "titan.tf US | x1000", "VA", 0, "titan.tf VA | x1000");
	Check("no region known: the name's own", "titan.tf HK | Paint Can x1000", "", 0, "titan.tf HK | Paint Can x1000");
	Check("already right", "titan.tf EU | x1000", "EU", 0, "titan.tf EU | x1000");
	Check("two-word region", "titan.tf HK 2 - Machine Attacks", "HK 2", 0, "titan.tf HK 2 | Machine Attacks");
	Check("no region at all", "titan.tf | Test Server", "", 0, "titan.tf | Test Server");
	Check("region added", "titan.tf | Test Server", "SG", 0, "titan.tf SG | Test Server");
	Check("idle server (#1530)", "titan.tf | Idle", "HK", 0, "titan.tf HK | Idle");
	Check("dash inside the mode stays", "titan.tf HK - Explore and Adventure - Day 2", "US", 0, "titan.tf US | Explore and Adventure - Day 2");
	Check("not ours: untouched", "Some other server", "US", 0, "Some other server");
}

void Test_NamesLevel()
{
	Check("behind the region", "titan.tf HK | x1000", "HK", 3, "titan.tf HK Level 3 | x1000");
	Check("a map config's name", "titan.tf US - Turbine x1000", "HK", 1, "titan.tf HK Level 1 | Turbine x1000");
	Check("two-word region", "titan.tf HK 2 | Machine Attacks", "", 2, "titan.tf HK 2 Level 2 | Machine Attacks");
	Check("no region", "titan.tf | Test Server", "", 2, "titan.tf Level 2 | Test Server");
	Check("idle server", "titan.tf | Idle", "HK", 3, "titan.tf HK Level 3 | Idle");
	Check("dash inside the mode stays", "titan.tf HK | Explore and Adventure - Day 2", "", 1, "titan.tf HK Level 1 | Explore and Adventure - Day 2");
	Check("not ours: untouched", "Some other server", "US", 3, "Some other server");
}

void Test_NamesLevelChange()
{
	Check("the same level twice", "titan.tf HK Level 3 | x1000", "", 3, "titan.tf HK Level 3 | x1000");
	Check("up", "titan.tf HK Level 2 | x1000", "", 3, "titan.tf HK Level 3 | x1000");
	Check("down", "titan.tf HK 2 Level 3 | x1000", "", 2, "titan.tf HK 2 Level 2 | x1000");
	Check("away", "titan.tf HK Level 1 | x1000", "", 0, "titan.tf HK | x1000");
	Check("away with no region", "titan.tf Level 1 | Test Server", "", 0, "titan.tf | Test Server");
	Check("the same level twice with no region", "titan.tf Level 1 | Test Server", "", 1, "titan.tf Level 1 | Test Server");
	Check("the server moves", "titan.tf HK Level 3 | x1000", "MY", 3, "titan.tf MY Level 3 | x1000");
}

void Test_NamesSplit()
{
	char region[16], mode[192];
	AssertTrue("titan.tf name", Names_Split("titan.tf US | x1000", region, sizeof(region), mode, sizeof(mode)));
	AssertStrEq("region", region, "US");
	AssertStrEq("mode", mode, "x1000");
	Names_Split("titan.tf Experiment 042 - Upward", region, sizeof(region), mode, sizeof(mode));
	AssertStrEq("long first part is no region", region, "");
	AssertStrEq("whole rest is the mode", mode, "Experiment 042 - Upward");
	AssertFalse("other brand", Names_Split("Other | x1000", region, sizeof(region), mode, sizeof(mode)));
}

void Test_NamesSplitLevel()
{
	char region[16], mode[192];
	Names_Split("titan.tf HK 2 Level 3 | x1000", region, sizeof(region), mode, sizeof(mode));
	AssertStrEq("the region alone", region, "HK 2");
	AssertStrEq("the mode alone", mode, "x1000");
	Names_Split("titan.tf Level 3 | x1000", region, sizeof(region), mode, sizeof(mode));
	AssertStrEq("a level is no region", region, "");
	AssertStrEq("the mode behind it", mode, "x1000");
	Names_Split("titan.tf HK | Level 3 x1000", region, sizeof(region), mode, sizeof(mode));
	AssertStrEq("a level in the mode stays", mode, "Level 3 x1000");
}

void Test_NamesTags()
{
	char tags[256];
	Names_CleanTags("increased_maxplayerstitan,24/7,fast", false, tags, sizeof(tags));
	AssertStrEq("glued tags split", tags, "increased_maxplayers,titan,24/7,fast");
	Names_CleanTags("titan,24/7,titan, fast,,TITAN", false, tags, sizeof(tags));
	AssertStrEq("each tag once", tags, "titan,24/7,fast");
	Names_CleanTags("titan,SandBox_Addons,fast", false, tags, sizeof(tags));
	AssertStrEq("sandbox tag off a sandbox map", tags, "titan,fast");
	Names_CleanTags("titan,SandBox_Addons,fast", true, tags, sizeof(tags));
	AssertStrEq("sandbox tag on a sandbox map", tags, "titan,SandBox_Addons,fast");
	Names_CleanTags("breakfast,titan", false, tags, sizeof(tags));
	AssertStrEq("unknown tags stay whole", tags, "breakfast,titan");
}
