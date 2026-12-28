// Tests of the pure rules of titan-mvm's run modifiers (titan-mvm/mods-pure.sp, #883): when RED's respawns are held,
// and which client commands would bring a downed player back (#3604). Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/mods-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm run modifiers",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/mods-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-mods");
	Tests_Run("when respawns are held", Test_Holds);
	Tests_Run("commands that respawn", Test_Commands);
	Tests_End();
}

void Test_Holds()
{
	int hardcore = Mods_With(0, MODS_HARDCORE, true);
	int none = Mods_With(0, MODS_NO_RESPAWNS, true);
	AssertEq("Hardcore in a wave", Mods_HoldsRespawns(hardcore, true), true);
	AssertEq("Hardcore between two waves", Mods_HoldsRespawns(hardcore, false), false);
	AssertEq("No Respawns in a wave", Mods_HoldsRespawns(none, true), true);
	AssertEq("No Respawns between two waves", Mods_HoldsRespawns(none, false), true);
	AssertEq("Glass Cannon", Mods_HoldsRespawns(Mods_With(0, MODS_GLASS, true), true), false);
}

void Test_Commands()
{
	AssertEq("a buyback in a wave", Mods_CommandRespawns("td_buyback", false), true);
	AssertEq("a buyback between two waves", Mods_CommandRespawns("td_buyback", true), true);
	AssertEq("a class pick between two waves", Mods_CommandRespawns("joinclass", true), true);
	AssertEq("a class pick in a wave waits by itself", Mods_CommandRespawns("joinclass", false), false);
	AssertEq("another command", Mods_CommandRespawns("jointeam", true), false);
}
