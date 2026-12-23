// Tests of titan-server's pure decisions (titan-server/pure.sp): when the
// welcome window opens on join, and which weapons nobody holds; the server
// name and sv_tags (titan-server/names.sp, #982). Run by
// `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-server/pure.sp"
#include "../titan-server/names.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server",
	author = "Titan",
	description = "SourceMod tests of titan-server/pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server");
	Tests_Run("Join_ShouldWelcome first spawn", Test_WelcomeFirstSpawn);
	Tests_Run("Join_ShouldWelcome once per connection", Test_WelcomeOnce);
	Tests_Run("Join_ShouldWelcome not for bots", Test_WelcomeNoBots);
	Tests_Run("Join_ShouldWelcome after the class menu", Test_WelcomeAfterClass);
	Tests_Run("Join_ShouldWelcome turned off", Test_WelcomeOff);
	Tests_Run("Fixes_IsOrphanWeapon left in the world", Test_OrphanWeapon);
	Tests_Run("Fixes_IsOrphanWeapon held or a disguise", Test_OrphanWeaponNot);
	Tests_Run("TeamGuard_NeedsRestore Gun Game kill flip and unknown lists", Test_TeamGuard);
	Tests_Run("PackWarn_Names one pack, more packs", Test_PackWarnNames);
	Tests_Run("Names_Format one format, the server's region", Test_NamesFormat);
	Tests_Run("Names_Split region and mode", Test_NamesSplit);
	Tests_Run("Names_CleanTags glued, repeated and sandbox tags", Test_NamesTags);
	Tests_Run("Staged_StepAt wait, round end, now", Test_StagedStep);
	Tests_Run("Staged_WarnMark 10, 5 and 1 min once each", Test_StagedWarn);
	Tests_End();
}

void Test_StagedStep()
{
	AssertTrue("just staged", Staged_StepAt(0, 10800) == StagedStep_Wait);
	AssertTrue("a second short", Staged_StepAt(10799, 10800) == StagedStep_Wait);
	AssertTrue("3 h", Staged_StepAt(10800, 10800) == StagedStep_RoundEnd);
	AssertTrue("just under 6 h", Staged_StepAt(21599, 10800) == StagedStep_RoundEnd);
	AssertTrue("6 h", Staged_StepAt(21600, 10800) == StagedStep_Now);
}

void Test_StagedWarn()
{
	AssertTrue("3 h: nothing yet", Staged_WarnMark(10800, 10800, 0) == 0);
	AssertTrue("10 min left", Staged_WarnMark(21000, 10800, 0) == 10);
	AssertTrue("not twice", Staged_WarnMark(21030, 10800, 10) == 0);
	AssertTrue("5 min left", Staged_WarnMark(21300, 10800, 10) == 5);
	AssertTrue("1 min left", Staged_WarnMark(21540, 10800, 5) == 1);
	AssertTrue("last mark only once", Staged_WarnMark(21570, 10800, 1) == 0);
	AssertTrue("first check is late: still starts at 10", Staged_WarnMark(30000, 10800, 0) == 10);
}

void Test_OrphanWeapon()
{
	AssertTrue("no owner, no holder, no parent, solid box, drawn", Fixes_IsOrphanWeapon(-1, -1, -1, 2, 128));
	AssertTrue("solid vphysics, no effects", Fixes_IsOrphanWeapon(-1, -1, -1, 6, 0));
}

void Test_TeamGuard()
{
	AssertTrue("RED list, number flipped to BLU by the Gun Game script", TeamGuard_NeedsRestore(3, 2));
	AssertTrue("spectator list, number written back to RED", TeamGuard_NeedsRestore(2, 1));
	AssertFalse("number matches the list", TeamGuard_NeedsRestore(2, 2));
	AssertFalse("list not known yet (joining)", TeamGuard_NeedsRestore(3, -1));
	AssertTrue("FF2 boss swap: BLU lists every player claiming BLU", TeamGuard_OnNumberList(1, 1));
	AssertTrue("BLU list longer than its claimers (an old stuck entry)", TeamGuard_OnNumberList(1, 2));
	AssertFalse("Gun Game flip: BLU list one short of its claimers", TeamGuard_OnNumberList(4, 3));
}

void Test_OrphanWeaponNot()
{
	AssertFalse("owned by a player", Fixes_IsOrphanWeapon(5, 5, 5, 0, 129));
	AssertFalse("holder set, owner entity gone", Fixes_IsOrphanWeapon(-1, 5, -1, 2, 0));
	AssertFalse("parented", Fixes_IsOrphanWeapon(-1, -1, 7, 2, 0));
	AssertFalse("Spy disguise weapon (not solid, not drawn)", Fixes_IsOrphanWeapon(-1, -1, -1, 0, 176));
	AssertFalse("not solid", Fixes_IsOrphanWeapon(-1, -1, -1, 0, 0));
	AssertFalse("not drawn", Fixes_IsOrphanWeapon(-1, -1, -1, 2, 32));
}

void Test_WelcomeFirstSpawn()
{
	AssertTrue("RED, class, alive", Join_ShouldWelcome(true, true, 42, 0, 2, 1, true));
	AssertTrue("BLU, class, alive", Join_ShouldWelcome(true, true, 42, 0, 3, 9, true));
}

void Test_WelcomeOnce()
{
	AssertFalse("same userid again (respawn, map change)", Join_ShouldWelcome(true, true, 42, 42, 2, 1, true));
	AssertTrue("new userid in the slot (reconnect)", Join_ShouldWelcome(true, true, 43, 42, 2, 1, true));
	AssertFalse("no userid", Join_ShouldWelcome(true, true, 0, 0, 2, 1, true));
}

void Test_WelcomeNoBots()
{
	AssertFalse("bot, SourceTV or replay", Join_ShouldWelcome(true, false, 42, 0, 2, 1, true));
}

void Test_WelcomeAfterClass()
{
	AssertFalse("unassigned", Join_ShouldWelcome(true, true, 42, 0, 0, 1, true));
	AssertFalse("spectator", Join_ShouldWelcome(true, true, 42, 0, 1, 1, true));
	AssertFalse("no class yet (class menu open)", Join_ShouldWelcome(true, true, 42, 0, 2, 0, true));
	AssertFalse("dead", Join_ShouldWelcome(true, true, 42, 0, 2, 1, false));
}

void Test_WelcomeOff()
{
	AssertFalse("titan_join_welcome 0", Join_ShouldWelcome(false, true, 42, 0, 2, 1, true));
}

void Test_PackWarnNames()
{
	char names[128];
	PackWarn_Names("Titan Maps", 1, names, sizeof(names));
	AssertStrEq("one pack", names, "Titan Maps");
	PackWarn_Names("Titan Maps", 3, names, sizeof(names));
	AssertStrEq("three packs", names, "Titan Maps and 2 more");
}

void Test_NamesFormat()
{
	char name[256];
	Names_Format("titan.tf HK - Turbine x1000", "US", name, sizeof(name));
	AssertStrEq("map config region swapped for the server's", name, "titan.tf US | Turbine x1000");
	Names_Format("titan.tf US | x1000", "VA", name, sizeof(name));
	AssertStrEq("place code (titan_place, #1138) over the region", name, "titan.tf VA | x1000");
	Names_Format("titan.tf HK | Paint Can x1000", "", name, sizeof(name));
	AssertStrEq("no region known: the name's own", name, "titan.tf HK | Paint Can x1000");
	Names_Format("titan.tf EU | x1000", "EU", name, sizeof(name));
	AssertStrEq("already right", name, "titan.tf EU | x1000");
	Names_Format("titan.tf HK 2 - Machine Attacks", "HK 2", name, sizeof(name));
	AssertStrEq("two-word region", name, "titan.tf HK 2 | Machine Attacks");
	Names_Format("titan.tf | Test Server", "", name, sizeof(name));
	AssertStrEq("no region at all", name, "titan.tf | Test Server");
	Names_Format("titan.tf | Test Server", "SG", name, sizeof(name));
	AssertStrEq("region added", name, "titan.tf SG | Test Server");
	Names_Format("titan.tf | Idle", "HK", name, sizeof(name));
	AssertStrEq("idle server (#1530)", name, "titan.tf HK | Idle");
	Names_Format("titan.tf HK - Explore and Adventure - Day 2", "US", name, sizeof(name));
	AssertStrEq("dash inside the mode stays", name, "titan.tf US | Explore and Adventure - Day 2");
	Names_Format("Some other server", "US", name, sizeof(name));
	AssertStrEq("not ours: untouched", name, "Some other server");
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
