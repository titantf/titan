// Tests of who is in the round, per game mode (include/titan/law/round.inc,
// #1747): one player who must count and one who must not, "the last three
// alive" included.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/law/round>

#include "harness.sp"

#define RED 2
#define BLU 3
#define SPECTATOR 1
#define ONLY_RED (1 << RED)
#define ONLY_BLU (1 << BLU)

public Plugin myinfo =
{
	name = "Titan tests: who is in the round",
	author = "Titan",
	description = "SourceMod tests of titan/law/round.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-law-round");
	Tests_Run("codes", Test_Codes);
	Tests_Run("kind of a mode", Test_Kind);
	Tests_Run("normal modes", Test_Both);
	Tests_Run("one side against RED (Freak Fortress, Saxton Hale, Deathrun, The Hidden, MvM)", Test_Red);
	Tests_Run("bowling maps", Test_Blue);
	Tests_Run("Slender Fortress", Test_Slender);
	Tests_Run("Slender Fortress, top 3", Test_SlenderTop3);
	Tests_Run("Freak Fortress, top 3", Test_RedTop3);
	Tests_Run("an enemy nobody plays", Test_Unplayed);
	Tests_Run("the other team", Test_OtherTeam);
	Tests_End();
}

/** Does an event of a player count for a rule on `teamMask`, as titan-law and the matcher decide it? */
static bool Counts(LawRoundKind kind, LawSide side, int team, const char[] code, int teamMask = 0, bool was = false)
{
	return Law_SideCounts(Law_EventSide(kind, side, code, was), teamMask, team);
}

void Test_Codes()
{
	AssertTrue("a kill", Law_IsRoundCode("kill"));
	AssertTrue("outliving", Law_IsRoundCode("outlive"));
	AssertTrue("a picked up gem", Law_IsRoundCode("pickup_gem"));
	AssertFalse("a job on time", Law_IsRoundCode("finish_job_lvl3"));
	AssertFalse("a gem", Law_IsRoundCode("gem"));
	AssertFalse("a round start", Law_IsRoundCode("internal_roundstart"));
	AssertTrue("top damage", Law_IsRoundEndCode("top_damage_top1"));
	AssertFalse("a win", Law_IsRoundEndCode("win_round"));
}

void Test_Kind()
{
	AssertTrue("Slender first", Law_KindFor(true, true, RED) == LawRound_Slender);
	AssertTrue("the mode's file", Law_KindFor(false, true, -1) == LawRound_Red);
	AssertTrue("the server type", Law_KindFor(false, false, RED) == LawRound_Red);
	AssertTrue("a bowling map", Law_KindFor(false, false, BLU) == LawRound_Blue);
	AssertTrue("any other", Law_KindFor(false, false, -1) == LawRound_Both);
	// Attack on Teufort with all players on BLU (#3601), on a server where RED plays the round.
	LawRoundKind blu = Law_KindFor(false, true, RED, true);
	AssertTrue("the players are on BLU", blu == LawRound_Blue);
	AssertTrue("a BLU player's kill", Counts(blu, Law_SideFor(blu, BLU), BLU, "kill"));
	AssertTrue("a BLU player's wave", Counts(blu, Law_SideFor(blu, BLU), BLU, "win_wave"));
	AssertFalse("a kill on RED, the robots' side", Counts(blu, Law_SideFor(blu, RED), RED, "kill"));
}

void Test_Both()
{
	LawRoundKind kind = LawRound_Both;
	AssertTrue("RED", Counts(kind, Law_SideFor(kind, RED), RED, "kill"));
	AssertTrue("BLU", Counts(kind, Law_SideFor(kind, BLU), BLU, "kill"));
	AssertFalse("spectator", Counts(kind, Law_SideFor(kind, SPECTATOR), SPECTATOR, "play_round"));
	AssertTrue("spectator who played the round", Counts(kind, Law_SideFor(kind, SPECTATOR), SPECTATOR, "play_round", 0, true));
	AssertTrue("spectator hands in a job", Counts(kind, Law_SideFor(kind, SPECTATOR), SPECTATOR, "finish_job"));
}

void Test_Red()
{
	LawRoundKind kind = LawRound_Red;
	LawSide red = Law_SideFor(kind, RED);
	LawSide blu = Law_SideFor(kind, BLU);
	AssertTrue("RED", Counts(kind, red, RED, "kill"));
	AssertTrue("RED outlives", Counts(kind, red, RED, "outlive"));
	AssertFalse("the boss outlives", Counts(kind, blu, BLU, "outlive"));
	AssertFalse("the boss wins", Counts(kind, blu, BLU, "win_round"));
	AssertTrue("the boss wins, a rule on BLU", Counts(kind, blu, BLU, "win_round", ONLY_BLU));
	AssertFalse("the boss, a rule on both teams", Counts(kind, blu, BLU, "win_round", ONLY_RED | ONLY_BLU));
	AssertTrue("the boss plays a round", Counts(kind, blu, BLU, "play_round"));
	AssertTrue("the boss, active time played", Counts(kind, blu, BLU, "play_active"));
	AssertTrue("kills as the boss", Counts(kind, blu, BLU, "ff2_boss_kill"));
	AssertFalse("spectator", Counts(kind, Law_SideFor(kind, SPECTATOR), SPECTATOR, "win_round", ONLY_BLU, true));
}

void Test_Blue()
{
	LawRoundKind kind = LawRound_Blue;
	AssertTrue("BLU", Counts(kind, Law_SideFor(kind, BLU), BLU, "win_round"));
	AssertFalse("RED", Counts(kind, Law_SideFor(kind, RED), RED, "win_round"));
}

void Test_Slender()
{
	LawRoundKind kind = LawRound_Slender;
	LawSide red = Law_SideFor(kind, RED, true);
	LawSide caught = Law_SideFor(kind, RED);
	LawSide waits = Law_SideFor(kind, BLU);
	LawSide proxy = Law_SideFor(kind, BLU, false, true);
	AssertTrue("RED in the round", Counts(kind, red, RED, "sf_finditem"));
	AssertFalse("RED, caught", Counts(kind, caught, RED, "outlive", ONLY_RED));
	AssertFalse("waits on BLU", Counts(kind, waits, BLU, "outlive"));
	AssertFalse("waits on BLU, a rule on BLU", Counts(kind, waits, BLU, "outlive", ONLY_BLU));
	AssertFalse("waits on BLU, time played", Counts(kind, waits, BLU, "play_time"));
	AssertFalse("waits on BLU, active time played", Counts(kind, waits, BLU, "play_active"));
	AssertTrue("waits on BLU, opens the inventory", Counts(kind, waits, BLU, "open_inventory"));
	AssertFalse("waited the whole round", Counts(kind, waits, BLU, "play_round"));
	AssertTrue("caught, played the round", Counts(kind, waits, BLU, "play_round", 0, true));
	AssertTrue("caught, top damage", Counts(kind, waits, BLU, "top_damage_top2", 0, true));
	AssertFalse("caught, BLU wins", Counts(kind, waits, BLU, "win_round", 0, true));
	AssertFalse("proxy", Counts(kind, proxy, BLU, "kill"));
	AssertFalse("proxy, plays a round", Counts(kind, proxy, BLU, "play_round"));
	AssertTrue("proxy, a rule on BLU", Counts(kind, proxy, BLU, "kill", ONLY_BLU));
}

/** Players of a side who are "still alive" for a placement rule. */
static int StillIn(LawSide side, int alive, int dead)
{
	int count = 0;
	for (int i = 0; i < alive + dead; i++)
	{
		count += Law_StillIn(side, i < alive) ? 1 : 0;
	}
	return count;
}

void Test_SlenderTop3()
{
	LawRoundKind kind = LawRound_Slender;
	LawSide red = Law_SideFor(kind, RED, true);
	LawSide waits = Law_SideFor(kind, BLU);
	// Three of eight still play; three wait on BLU and are alive too.
	AssertEq("RED", StillIn(red, 3, 5), 3);
	AssertEq("BLU", StillIn(waits, 3, 0), 0);
	AssertTrue("a RED one of them", Counts(kind, red, RED, "outlive"));
	AssertFalse("one who waits", Counts(kind, waits, BLU, "outlive"));
}

void Test_Unplayed()
{
	AssertFalse("a kill of a player", Law_IsUnplayed("kill", false, false));
	AssertTrue("a kill of an AFK player", Law_IsUnplayed("kill", false, true));
	AssertTrue("a kill while the server plays", Law_IsUnplayed("kill", true, false));
	AssertTrue("damage to an AFK player", Law_IsUnplayed("damage", false, true));
	AssertFalse("the sentry of an AFK Engineer", Law_IsUnplayed("destroy_building", false, true));
	AssertFalse("the same while it is carried", Law_IsUnplayed("destroy_building_while", false, true));
	AssertFalse("sapping it", Law_IsUnplayed("sap_building", false, true));
	AssertTrue("a building while the server plays", Law_IsUnplayed("destroy_building", true, true));
}

void Test_OtherTeam()
{
	AssertEq("RED", Law_OtherTeam(RED), BLU);
	AssertEq("BLU", Law_OtherTeam(BLU), RED);
	AssertEq("spectator", Law_OtherTeam(SPECTATOR), SPECTATOR);
	AssertEq("no team", Law_OtherTeam(0), 0);
}

void Test_RedTop3()
{
	LawRoundKind kind = LawRound_Red;
	AssertEq("RED", StillIn(Law_SideFor(kind, RED), 3, 9), 3);
	AssertEq("spectators", StillIn(Law_SideFor(kind, SPECTATOR), 3, 0), 0);
	AssertFalse("the boss alone", Counts(kind, Law_SideFor(kind, BLU), BLU, "outlive"));
}
