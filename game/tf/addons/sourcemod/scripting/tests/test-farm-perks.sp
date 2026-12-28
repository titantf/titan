// Tests of the farm perks of the Idle server: which perks work, which time runs down, the prices, the line
// (game/server/plugins/achievement_strange/farm_pure.sp, titantf/titan#1754). Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../../../../../server/plugins/achievement_strange/farm_pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: farm perks",
	author = "Titan",
	description = "SourceMod tests of achievement_strange/farm_pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

#define RATE (1 << FarmPerk_Rate)
#define GOD  (1 << FarmPerk_God)

public void OnPluginStart()
{
	Tests_Begin("farm-perks");
	Tests_Run("Farm_Cost", Test_Cost);
	Tests_Run("Farm_NextRate", Test_Rate);
	Tests_Run("Farm_Active", Test_Active);
	Tests_Run("Farm_Effect", Test_Effect);
	Tests_Run("Farm_Running", Test_Running);
	Tests_Run("Farm_Line", Test_Line);
	Tests_Run("Farm_LeftText", Test_LeftText);
	Tests_Run("Farm_MinutesText", Test_Minutes);
	Tests_Run("Farm_TargetTeam", Test_TargetTeam);
	Tests_Run("Farm_TargetText", Test_TargetText);
	Tests_End();
}

void Test_Cost()
{
	AssertEq("a minute of one perk", Farm_Cost(FarmPerk_God + 1, 1), 100);
	AssertEq("10 hours of one perk", Farm_Cost(FarmPerk_God + 1, 600), 60000);
	AssertEq("all perks cost double", Farm_Cost(FARM_POOL_ALL, 600), 120000);
}

void Test_Rate()
{
	AssertEq("the next one", Farm_NextRate(5), 7);
	AssertEq("a rate that is not in the list", Farm_NextRate(4), 5);
	AssertEq("from the last to the first", Farm_NextRate(10), 2);
}

void Test_Effect() // #3249, in tenths
{
	AssertEq("a perk that works", RoundToNearest(Farm_Effect(FarmPerk_Rate, 0, RATE, 0.2) * 10.0), 2);
	AssertEq("it still works", RoundToNearest(Farm_Effect(FarmPerk_Rate, RATE, RATE | GOD, 0.2) * 10.0), 2);
	AssertEq("it ended: off", RoundToNearest(Farm_Effect(FarmPerk_Rate, RATE | GOD, GOD, 0.2) * 10.0), 10);
	AssertEq("only another perk works: left alone", RoundToNearest(Farm_Effect(FarmPerk_Rate, GOD, GOD, 0.2) * 10.0), 0);
	AssertEq("another perk ended: left alone", RoundToNearest(Farm_Effect(FarmPerk_Rate, GOD, 0, 0.2) * 10.0), 0);
}

void Test_Active()
{
	int left[FARM_POOLS];
	AssertEq("nothing without time", Farm_Active(FARM_ALL_PERKS, false, left), 0);
	AssertEq("Titan+ needs no time", Farm_Active(FARM_ALL_PERKS, true, left), FARM_ALL_PERKS);
	AssertEq("Titan+ keeps what is off, off", Farm_Active(GOD, true, left), GOD);
	left[FarmPerk_God + 1] = 60;
	AssertEq("only the perk with time", Farm_Active(FARM_ALL_PERKS, false, left), GOD);
	AssertEq("not a perk that is off", Farm_Active(RATE, false, left), 0);
	left[FARM_POOL_ALL] = 60;
	AssertEq("time for all works for each perk", Farm_Active(RATE | GOD, false, left), RATE | GOD);
}

void Test_Running()
{
	int left[FARM_POOLS];
	left[FarmPerk_God + 1] = 60;
	left[FarmPerk_Rate + 1] = 30;
	AssertEq("nothing works, nothing runs", Farm_Running(0, false, left), 0);
	AssertEq("Titan+ uses no time", Farm_Running(GOD, true, left), 0);
	int running = Farm_Running(RATE | GOD, false, left);
	AssertEq("each perk has its own time", running, (1 << (FarmPerk_Rate + 1)) | (1 << (FarmPerk_God + 1)));
	AssertEq("the one that ends first", Farm_FirstToEnd(running, left), FarmPerk_Rate + 1);
	left[FARM_POOL_ALL] = 600;
	AssertEq("time for all goes first", Farm_Running(RATE | GOD, false, left), 1 << FARM_POOL_ALL);
	AssertEq("nothing ends when nothing runs", Farm_FirstToEnd(0, left), -1);
}

void Test_Line()
{
	int left[FARM_POOLS];
	char text[64];
	left[FarmPerk_God + 1] = 3725;
	Farm_Line(GOD, false, left, text, sizeof(text));
	AssertStrEq("one perk", text, "God mode: 1:02:05 left");
	left[FARM_POOL_ALL] = 545;
	Farm_Line(GOD, false, left, text, sizeof(text));
	AssertStrEq("all perks", text, "All perks: 9:05 left");
	Farm_Line(GOD, true, left, text, sizeof(text));
	AssertStrEq("Titan+", text, "Farm perks on (Titan+)");
	Farm_Line(0, true, left, text, sizeof(text));
	AssertStrEq("no perk works", text, "");
}

void Test_LeftText()
{
	int left[FARM_POOLS];
	char text[64];
	left[FarmPerk_God + 1] = 600;
	Farm_LeftText(FarmPerk_God + 1, left, text, sizeof(text));
	AssertStrEq("its own time", text, "Time left: 10:00");
	left[FARM_POOL_ALL] = 545;
	Farm_LeftText(FarmPerk_God + 1, left, text, sizeof(text));
	AssertStrEq("time for all runs first", text, "All perks: 9:05 left, then 10:00");
	Farm_LeftText(FarmPerk_Rate + 1, left, text, sizeof(text));
	AssertStrEq("only time for all", text, "All perks: 9:05 left");
	Farm_LeftText(FARM_POOL_ALL, left, text, sizeof(text));
	AssertStrEq("the page of all perks", text, "Time left: 9:05");
}

void Test_Minutes()
{
	char text[24];
	Farm_MinutesText(30, text, sizeof(text));
	AssertStrEq("minutes", text, "30 minutes");
	Farm_MinutesText(60, text, sizeof(text));
	AssertStrEq("one hour", text, "1 hour");
	Farm_MinutesText(600, text, sizeof(text));
	AssertStrEq("hours", text, "10 hours");
}

int TargetTeam(int current, int redStand, int bluStand, int redPlay, int bluPlay)
{
	int standing[2], playing[2];
	standing[0] = redStand;
	standing[1] = bluStand;
	playing[0] = redPlay;
	playing[1] = bluPlay;
	return Farm_TargetTeam(current, standing, playing);
}

void Test_TargetTeam()
{
	AssertEq("an AFK player on BLU: our target is on RED", TargetTeam(1, 0, 1, 3, 0), 0);
	AssertEq("an AFK player on RED: our target is on BLU", TargetTeam(0, 2, 0, 0, 3), 1);
	AssertEq("nobody AFK: against the team that plays", TargetTeam(0, 0, 0, 1, 0), 1);
	AssertEq("nobody AFK, BLU plays", TargetTeam(1, 0, 0, 0, 2), 0);
	AssertEq("as many on both: it stays", TargetTeam(1, 0, 0, 2, 2), 1);
	AssertEq("targets on both teams: it stays", TargetTeam(0, 1, 1, 3, 0), 0);
	AssertEq("no team yet", TargetTeam(-1, 0, 0, 0, 0), 0);
}

void Test_TargetText()
{
	char text[64];
	Farm_TargetText(2, true, text, sizeof(text));
	AssertStrEq("players come first", text, "Targets now: 2 players\nStrange weapons count them");
	Farm_TargetText(1, false, text, sizeof(text));
	AssertStrEq("one player", text, "Targets now: 1 player\nStrange weapons count them");
	Farm_TargetText(0, true, text, sizeof(text));
	AssertStrEq("only our own", text, "Target now: our own account\nStrange weapons count it");
	Farm_TargetText(0, false, text, sizeof(text));
	AssertStrEq("nothing", text, "No target right now\nStrange weapons ignore bots");
}
