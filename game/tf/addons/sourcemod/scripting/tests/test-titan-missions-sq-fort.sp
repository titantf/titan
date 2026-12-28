// Tests of the Defend the Fort team contract's rules (titan-missions/sidequest-fort-rules.sp,
// #1290): health and its damage factor, the per-hit and per-second caps, the siege, the Sentry
// Buster, the alert, the result, and how it plays (each team its own fort on PvP).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-missions/sidequest-rules.sp"
#include "../titan-missions/sidequest-rules-race.sp"
#include "../titan-missions/sidequest-rules-duel.sp"
#include "../titan-missions/sidequest-fort-rules.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-missions fort",
	author = "Titan",
	description = "SourceMod tests of titan-missions/sidequest-fort-rules.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-missions-sq-fort");
	Tests_Run("SideQuest_FortHealth", Test_Health);
	Tests_Run("SideQuest_FortFactor", Test_Factor);
	Tests_Run("SideQuest_FortHit", Test_Hit);
	Tests_Run("SideQuest_FortHitKind", Test_HitKind);
	Tests_Run("the caps let a fort fall in time", Test_FallsInTime);
	Tests_Run("SideQuest_FortTenth and _FortWeaker", Test_Tenth);
	Tests_Run("SideQuest_FortNear", Test_Near);
	Tests_Run("SideQuest_FortSiege", Test_Siege);
	Tests_Run("SideQuest_FortBusterHit", Test_Buster);
	Tests_Run("SideQuest_FortHeavy", Test_Heavy);
	Tests_Run("SideQuest_FortSetupCheck", Test_SetupCheck);
	Tests_Run("SideQuest_FortResult", Test_Result);
	Tests_Run("kind id and play mode", Test_Kind);
	Tests_End();
}

void Test_Health()
{
	AssertEq("no defenders counts one", SideQuest_FortHealth(0, 1.0), 3000);
	AssertEq("one defender", SideQuest_FortHealth(1, 1.0), 3000);
	AssertEq("six defenders", SideQuest_FortHealth(6, 1.0), 5500);
	AssertEq("capped", SideQuest_FortHealth(24, 1.0), 8000);
	AssertEq("factor below 1 counts 1", SideQuest_FortHealth(6, 0.5), 5500);
	AssertEq("x1000, full server", SideQuest_FortHealth(12, 11.0), 88000);
}

void Test_Factor()
{
	AssertTrue("stock", SideQuest_FortFactor(0.0, false, false, 1.0) == 1.0);
	AssertTrue("x1000", SideQuest_FortFactor(0.0, true, false, 1.0) == SQ_FORT_X1000);
	AssertTrue("setting wins", SideQuest_FortFactor(3.0, true, true, 2.0) == 3.0);
	AssertTrue("MvM robots hit harder", SideQuest_FortFactor(0.0, false, true, 2.0) == 2.0);
	AssertTrue("PvP ignores the robots", SideQuest_FortFactor(0.0, false, false, 2.0) == 1.0);
	AssertTrue("x1000 MvM", SideQuest_FortFactor(0.0, true, true, 2.0) == SQ_FORT_X1000 * 2.0);
}

void Test_Hit()
{
	AssertEq("small hit", SideQuest_FortHit(50.0, 88000, 0.02, -1.0), 50);
	AssertEq("x1000 melee capped at 2 percent", SideQuest_FortHit(65000.0, 88000, 0.02, -1.0), 1760);
	AssertEq("no hit cap", SideQuest_FortHit(65000.0, 88000, 0.0, -1.0), 65000);
	AssertEq("per-second room", SideQuest_FortHit(1000.0, 88000, 0.02, 300.0), 300);
	AssertEq("no room left", SideQuest_FortHit(1000.0, 88000, 0.02, 0.0), 0);
	AssertEq("no damage", SideQuest_FortHit(0.0, 88000, 0.02, -1.0), 0);
}

void Test_HitKind()
{
	AssertEq("RED hits BLU's fort", SideQuest_FortHitKind(SQ_TEAM_RED, SQ_TEAM_BLU, true), SQ_FORT_HIT_COUNTS);
	AssertEq("BLU hits RED's fort", SideQuest_FortHitKind(SQ_TEAM_BLU, SQ_TEAM_RED, true), SQ_FORT_HIT_COUNTS);
	AssertEq("its own team", SideQuest_FortHitKind(SQ_TEAM_RED, SQ_TEAM_RED, true), SQ_FORT_HIT_OWN);
	AssertEq("its own team in setup", SideQuest_FortHitKind(SQ_TEAM_BLU, SQ_TEAM_BLU, false), SQ_FORT_HIT_OWN);
	AssertEq("in setup", SideQuest_FortHitKind(SQ_TEAM_RED, SQ_TEAM_BLU, false), SQ_FORT_HIT_SETUP);
	AssertEq("the world", SideQuest_FortHitKind(0, SQ_TEAM_BLU, true), SQ_FORT_HIT_NOBODY);
}

/** Seconds until a fort of `most` falls to `players` who each hit for `damage` every `gap` seconds, under the default caps. */
static float FallSeconds(int most, int players, float damage, float gap)
{
	float health = float(most);
	float second = 0.0;
	float hurt = 0.0;
	float next = 0.0;
	float now = 0.0;
	for (; health > 0.0 && now < 1000.0; now += 0.1)
	{
		if (now - second >= 1.0)
		{
			second = now;
			hurt = 0.0;
		}
		if (now < next)
		{
			continue;
		}
		next = now + gap;
		for (int i = 0; i < players; i++)
		{
			float room = float(most) * 0.05 - hurt;
			int take = SideQuest_FortHit(damage, most, 0.02, room > 0.0 ? room : 0.0);
			hurt += float(take);
			health -= float(take);
		}
	}
	return now;
}

/** A contract lasts 300 s: a few attackers bring a fort down well before that, none in a moment. */
void Test_FallsInTime()
{
	int stock1 = SideQuest_FortHealth(1, 1.0);
	int stock12 = SideQuest_FortHealth(12, 1.0);
	int big1 = SideQuest_FortHealth(1, SQ_FORT_X1000);
	int big12 = SideQuest_FortHealth(12, SQ_FORT_X1000);
	AssertTrue("one Soldier, one defender", FallSeconds(stock1, 1, 90.0, 0.8) < 60.0);
	AssertTrue("three Soldiers, twelve defenders", FallSeconds(stock12, 3, 90.0, 0.8) < 60.0);
	AssertTrue("x1000: one Soldier, one defender", FallSeconds(big1, 1, 990.0, 0.8) < 60.0);
	AssertTrue("x1000: one slow weapon", FallSeconds(big1, 1, 65000.0, 1.6) < 100.0);
	AssertTrue("x1000: three Soldiers, twelve defenders", FallSeconds(big12, 3, 990.0, 0.8) < 60.0);
	AssertTrue("x1000: a whole team needs 19 seconds at least", FallSeconds(big12, 12, 65000.0, 0.5) >= 19.0);
	// MvM has the robots' siege instead, with the same factor on both sides.
	float siege = SideQuest_FortSiege(4.0, 6.0, 0, 11.0, 1.0);
	AssertTrue("MvM x1000: ten robots against six defenders", float(SideQuest_FortHealth(6, 11.0)) / siege < 90.0);
}

void Test_Tenth()
{
	AssertEq("whole", SideQuest_FortTenth(33000.0, 33000), 10);
	AssertEq("a scratch is still the tenth tenth", SideQuest_FortTenth(32999.0, 33000), 10);
	AssertEq("a tenth lost", SideQuest_FortTenth(29700.0, 33000), 9);
	AssertEq("nearly down", SideQuest_FortTenth(1.0, 33000), 1);
	AssertEq("down", SideQuest_FortTenth(0.0, 33000), 0);
	AssertEq("no fort", SideQuest_FortTenth(5.0, 0), 0);
	AssertTrue("RED is weaker", SideQuest_FortWeaker(10.0, 20.0) == 10.0);
	AssertTrue("BLU is weaker", SideQuest_FortWeaker(20.0, 10.0) == 10.0);
}

void Test_Near()
{
	AssertTrue("small hatch", SideQuest_FortNear(32.0) == 160.0);
	AssertTrue("big hatch", SideQuest_FortNear(128.0) == 224.0);
}

void Test_Siege()
{
	AssertTrue("no time", SideQuest_FortSiege(3.0, 2.0, 1, 1.0, 0.0) == 0.0);
	AssertTrue("one in reach", SideQuest_FortSiege(1.0, 0.0, 0, 1.0, 1.0) == SQ_FORT_HIT_DPS);
	AssertTrue("a giant in reach", SideQuest_FortSiege(SideQuest_FortWeight(true), 0.0, 0, 1.0, 1.0) == SQ_FORT_HIT_DPS * SQ_FORT_GIANT);
	AssertTrue("a tank", SideQuest_FortSiege(0.0, 0.0, 1, 1.0, 0.5) == SQ_FORT_TANK_DPS * 0.5);
	AssertTrue("factor", SideQuest_FortSiege(0.0, 1.0, 0, 11.0, 1.0) == SQ_FORT_SHOOT_DPS * 11.0);
}

void Test_Buster()
{
	AssertEq("close", SideQuest_FortBusterHit(100.0, 10000), 2000);
	AssertEq("too far", SideQuest_FortBusterHit(400.0, 10000), 0);
	AssertEq("no fort", SideQuest_FortBusterHit(100.0, 0), 0);
}

void Test_Heavy()
{
	AssertFalse("a scratch", SideQuest_FortHeavy(100, 10000, 0.1));
	AssertTrue("a tenth", SideQuest_FortHeavy(1000, 10000, 0.1));
	AssertFalse("nothing lost", SideQuest_FortHeavy(0, 10000, 0.1));
}

void Test_SetupCheck()
{
	AssertEq("PvP setup", SideQuest_FortSetupCheck(true, false, 14), 1);
	AssertEq("PvP without setup: one look", SideQuest_FortSetupCheck(false, false, 14), -1);
	AssertEq("MvM: the wave was just won", SideQuest_FortSetupCheck(false, true, 14), 0);
	AssertEq("MvM: the ready-up", SideQuest_FortSetupCheck(true, true, 9), 1);
	AssertEq("MvM: the last look finds it", SideQuest_FortSetupCheck(true, true, 0), 1);
	AssertEq("MvM: no setup came", SideQuest_FortSetupCheck(false, true, 0), -1);
}

void Test_Result()
{
	AssertEq("going on", SideQuest_FortResult(500, false, true), 0);
	AssertEq("fell", SideQuest_FortResult(0, false, true), -1);
	AssertEq("stood", SideQuest_FortResult(500, true, true), 1);
	AssertEq("clock ran out in setup", SideQuest_FortResult(500, true, false), -1);
}

void Test_Kind()
{
	AssertEq("id", SideQuest_KindFromId("fort"), SQ_KIND_FORT);
	AssertFalse("not MvM only", SideQuest_MvMOnly(SQ_KIND_FORT));
	AssertEq("PvP: each team its own fort", SideQuest_PlayMode(SQ_KIND_FORT, true, false), SQ_MODE_RACE);
	AssertEq("one-team server (MvM): one team", SideQuest_PlayMode(SQ_KIND_FORT, false, false), SQ_MODE_TEAM);
	AssertEq("counts percent (#1277)", SideQuest_RaceScoreUnit(SQ_KIND_FORT), SQ_SCORE_PERCENT);
}
