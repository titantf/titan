// Tests of the rows of the challenge lists (titan-challenges/row-pure.sp), #3760.
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/menu>

#include "harness.sp"
#include "../titan-challenges/row-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: challenge rows",
	author = "Titan",
	description = "SourceMod tests of titan-challenges/row-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-challenge-rows");
	Tests_Run("no mission", Test_Plain);
	Tests_Run("a mission that fits", Test_Fits);
	Tests_Run("an episode without its title", Test_Episode);
	Tests_Run("long names", Test_Long);
	Tests_End();
}

static void Row_Is(const char[] name, const char[] mission, const char[] count, bool tracked, const char[] want)
{
	char out[128];
	Row_Text(out, sizeof(out), name, mission, count, tracked);
	AssertStrEq(name, out, want);
	AssertTrue("fits the row", Row_Letters(out) <= TITAN_MENU_WIDTH);
}

void Test_Plain()
{
	Row_Is("Payload Pro", "", "3/10", false, "Payload Pro 3/10");
	Row_Is("Payload Pro", "", "3/10", true, "★ Payload Pro 3/10");
	Row_Is("Eliminate Robots with Sentries", "", "6,599/30,000", true, "★ Eliminate Robot.. 6,599/30,000");
	// No room for two names next to these numbers.
	Row_Is("Eliminate Robots", "On Titan", "6,599/30,000", false, "Eliminate Robots 6,599/30,000");
}

void Test_Fits()
{
	Row_Is("Giant Hunter", "On Titan", "0/1", false, "Giant Hunter (On Titan) 0/1");
	Row_Is("Giant Hunter", "On Titan", "0/1", true, "★ Giant Hunter (On Titan) 0/1");
	Row_Is("Giant Hunter", "Adventure 1", "0/1", true, "★ Giant Hunter (Adventure 1) 0/1"); // 32 letters
	Row_Is("Boss Down", "Ep 2: Escape", "0/1", false, "Boss Down (Ep 2: Escape) 0/1");
}

void Test_Episode()
{
	Row_Is("Mission Complete", "Ep 2: Escape", "0/1", false, "Mission Complete (Ep 2) 0/1");
	Row_Is("Mission Complete", "Ep 10b: Hell", "0/1", true, "★ Mission Complete (Ep 10b) 0/1");
	Row_Is("Clean Sweep", "Ep 15 Hard: The Way to the Main Base", "0/1", true, "★ Clean Sweep (Ep 15 Hard) 0/1");
}

void Test_Long()
{
	Row_Is("Giants of the Pit", "Hellburg", "0/1", true, "★ Giants of the.. (Hellburg) 0/1");
	Row_Is("Disarm the Demoknights", "Ep 1 Hard: Machine Attacks", "0/1", true, "★ Disarm the D.. (Ep 1 Hard) 0/1");
	Row_Is("Everyone Is Here", "Ep 12b3 Hard: Bumper Cars 3", "0/1", true, "★ Everyone.. (Ep 12b3 Hard) 0/1");
	Row_Is("Giant Hunter", "A mission with a very long name", "0/1", false, "Giant Hun.. (A mission wi..) 0/1");
	Row_Is("★★★★★★★★★★★★★★★★", "On Titan", "0/1", true, "★ ★★★★★★★★★★★★★.. (On Titan) 0/1");
}
