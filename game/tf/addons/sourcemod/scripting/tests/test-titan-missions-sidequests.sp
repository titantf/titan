// Tests of the side quest rules (titan-missions/sidequest-rules.sp, #865):
// kinds, their weights and the director's pick (#1588), scaling, capture and defend steps, the class
// pick, the clock, the mode block-list and the extract and line rules
// (#1084, #1085), the crit window (#1089), the no upgrades round (#1090),
// the boss bar (#1092), the MvM giant hunt, money magnet and Sentry Buster
// (#1086 to #1088), revive the Medic (#1184), the nest (#1181) and the RED and
// BLU races (#941). Pickup and cart races: test-titan-missions-sidequests-pickups.sp;
// kill races: test-titan-missions-sidequests-kills.sp. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-missions/sidequest-rules.sp"
#include "../titan-missions/sidequest-rules-race.sp"
#include "../titan-missions/sidequest-weights.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-missions side quests",
	author = "Titan",
	description = "SourceMod tests of titan-missions/sidequest-rules.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-missions-sidequests");
	Tests_Run("SideQuest_KindFromId", Test_KindFromId);
	Tests_Run("SideQuest_DefaultWeight", Test_DefaultWeight);
	Tests_Run("SideQuest_ParseWeights", Test_ParseWeights);
	Tests_Run("SideQuest_PickKind", Test_PickKind);
	Tests_Run("SideQuest_ScaledCount", Test_ScaledCount);
	Tests_Run("SideQuest_CaptureStep", Test_CaptureStep);
	Tests_Run("SideQuest_DefendStep", Test_DefendStep);
	Tests_Run("SideQuest_MostCommonClass", Test_MostCommonClass);
	Tests_Run("SideQuest_FormatClock", Test_FormatClock);
	Tests_Run("SideQuest_ChanceHits", Test_ChanceHits);
	Tests_Run("SideQuest_WaitsForPlayers", Test_WaitsForPlayers);
	Tests_Run("SideQuest_LeastSeconds", Test_LeastSeconds);
	Tests_Run("SideQuest_GiantFresh", Test_GiantFresh);
	Tests_Run("SideQuest_Percent", Test_Percent);
	Tests_Run("SideQuest_IsBlocked", Test_IsBlocked);
	Tests_Run("SideQuest_EscortMoves", Test_EscortMoves);
	Tests_Run("SideQuest_EscortGetsOn", Test_EscortGetsOn);
	Tests_Run("SideQuest_KindSetting", Test_KindSetting);
	Tests_Run("SideQuest_SquadExtracted", Test_SquadExtracted);
	Tests_Run("SideQuest_LineAllowed", Test_LineAllowed);
	Tests_Run("SideQuest_LineCrossed", Test_LineCrossed);
	Tests_Run("SideQuest_LineResult", Test_LineResult);
	Tests_Run("SideQuest_CritsKills", Test_CritsKills);
	Tests_Run("SideQuest_CritsCond", Test_CritsCond);
	Tests_Run("SideQuest_BarByte", Test_BarByte);
	Tests_Run("SideQuest_BarLow", Test_BarLow);
	Tests_Run("SideQuest_BarFree", Test_BarFree);
	Tests_Run("SideQuest_IsPurchase", Test_IsPurchase);
	Tests_Run("SideQuest_MvMOnly", Test_MvMOnly);
	Tests_Run("SideQuest_WayPercent", Test_WayPercent);
	Tests_Run("SideQuest_MoneyResult", Test_MoneyResult);
	Tests_Run("SideQuest_IsRaceKind", Test_IsRaceKind);
	Tests_Run("SideQuest_RaceHolder", Test_RaceHolder);
	Tests_Run("SideQuest_RaceWinner", Test_RaceWinner);
	Tests_Run("SideQuest_RaceFirstTo", Test_RaceFirstTo);
	Tests_Run("SideQuest_RaceScoreText", Test_RaceScoreText);
	Tests_Run("SideQuest_MedicResult", Test_MedicResult);
	Tests_Run("SideQuest_MedicMayRise", Test_MedicMayRise);
	Tests_Run("SideQuest_NestResult", Test_NestResult);
	Tests_Run("SideQuest_NestGiantHealth", Test_NestGiantHealth);
	Tests_Run("SideQuest_NestHidden", Test_NestHidden);
	Tests_Run("SideQuest_ClassHealth", Test_ClassHealth);
	Tests_End();
}

void Test_KindFromId()
{
	AssertEq("escort", SideQuest_KindFromId("escort"), SQ_KIND_ESCORT);
	AssertEq("case", SideQuest_KindFromId("Capture"), SQ_KIND_CAPTURE);
	AssertEq("extract", SideQuest_KindFromId("extract"), SQ_KIND_EXTRACT);
	AssertEq("line", SideQuest_KindFromId("LINE"), SQ_KIND_LINE);
	AssertEq("giant", SideQuest_KindFromId("giant"), SQ_KIND_GIANT);
	AssertEq("money", SideQuest_KindFromId("Money"), SQ_KIND_MONEY);
	AssertEq("buster", SideQuest_KindFromId("buster"), SQ_KIND_BUSTER);
	AssertEq("crits", SideQuest_KindFromId("crits"), SQ_KIND_CRITS);
	AssertEq("noupgrades", SideQuest_KindFromId("NoUpgrades"), SQ_KIND_NOUPGRADES);
	AssertEq("medic", SideQuest_KindFromId("medic"), SQ_KIND_MEDIC);
	AssertEq("nest", SideQuest_KindFromId("Nest"), SQ_KIND_NEST);
	AssertEq("hotzone", SideQuest_KindFromId("hotzone"), SQ_KIND_HOTZONE);
	AssertEq("pumpkin", SideQuest_KindFromId("pumpkin"), SQ_KIND_PUMPKIN);
	AssertEq("cart", SideQuest_KindFromId("CART"), SQ_KIND_CART);
	AssertEq("unknown", SideQuest_KindFromId("nope"), SQ_KIND_NONE);
	AssertEq("empty", SideQuest_KindFromId(""), SQ_KIND_NONE);
	AssertEq("laststand", SideQuest_KindFromId("LastStand"), SQ_KIND_LASTSTAND);
	AssertEq("defuse", SideQuest_KindFromId("defuse"), SQ_KIND_DEFUSE);
	AssertEq("fort", SideQuest_KindFromId("fort"), SQ_KIND_FORT);
	AssertEq("target", SideQuest_KindFromId("Target"), SQ_KIND_TARGET);
	AssertEq("quiz", SideQuest_KindFromId("quiz"), SQ_KIND_QUIZ);
	AssertEq("typeword", SideQuest_KindFromId("typeword"), SQ_KIND_TYPEWORD);
	AssertEq("reverse", SideQuest_KindFromId("reverse"), SQ_KIND_REVERSE);
	AssertEq("simon", SideQuest_KindFromId("simon"), SQ_KIND_SIMON);
	AssertEq("the server's number of target", SQ_KIND_TARGET, 30);
	AssertEq("the server's number of reverse", SQ_KIND_REVERSE, 44);
	AssertEq("the server's number of simon", SQ_KIND_SIMON, 45);
	AssertEq("46 kinds", SQ_KIND_COUNT, 46);
}

void Test_DefaultWeight()
{
	AssertEq("a normal kind", SideQuest_DefaultWeight(SQ_KIND_ESCORT), SQ_WEIGHT_NORMAL);
	AssertEq("target elimination", SideQuest_DefaultWeight(SQ_KIND_TARGET), SQ_WEIGHT_NORMAL);
	AssertEq("the quiz", SideQuest_DefaultWeight(SQ_KIND_QUIZ), SQ_WEIGHT_NORMAL);
	AssertEq("first quick kind", SideQuest_DefaultWeight(SQ_KIND_TYPEWORD), SQ_WEIGHT_QUICK);
	AssertEq("last quick kind", SideQuest_DefaultWeight(SQ_KIND_REVERSE), SQ_WEIGHT_QUICK);
	AssertEq("Titan.TF says", SideQuest_DefaultWeight(SQ_KIND_SIMON), SQ_WEIGHT_NORMAL);
	AssertEq("crits are a staff start", SideQuest_DefaultWeight(SQ_KIND_CRITS), 0);
}

void Test_ParseWeights()
{
	int weights[SQ_KIND_COUNT];
	SideQuest_ParseWeights("", weights);
	AssertEq("empty: the default", weights[SQ_KIND_ESCORT], SQ_WEIGHT_NORMAL);
	AssertEq("empty: quick", weights[SQ_KIND_MATH], SQ_WEIGHT_QUICK);
	SideQuest_ParseWeights("quiz=200, Math = 0,crits=50,escort=-4,fort=99999,nope=5,defend", weights);
	AssertEq("set", weights[SQ_KIND_QUIZ], 200);
	AssertEq("off", weights[SQ_KIND_MATH], 0);
	AssertEq("crits on", weights[SQ_KIND_CRITS], 50);
	AssertEq("never below 0", weights[SQ_KIND_ESCORT], 0);
	AssertEq("capped", weights[SQ_KIND_FORT], SQ_WEIGHT_MOST);
	AssertEq("no number: the default", weights[SQ_KIND_DEFEND], SQ_WEIGHT_NORMAL);
	AssertEq("not named: the default", weights[SQ_KIND_TARGET], SQ_WEIGHT_NORMAL);
}

void Test_PickKind()
{
	bool feasible[SQ_KIND_COUNT];
	int weights[SQ_KIND_COUNT];
	SideQuest_ParseWeights("", weights);
	AssertEq("none", SideQuest_PickKind(feasible, weights, SQ_KIND_NONE, 3), SQ_KIND_NONE);
	feasible[SQ_KIND_DEFEND] = true;
	AssertEq("only the last one", SideQuest_PickKind(feasible, weights, SQ_KIND_DEFEND, 0), SQ_KIND_NONE);
	feasible[SQ_KIND_CAPTURE] = true;
	AssertEq("never twice", SideQuest_PickKind(feasible, weights, SQ_KIND_DEFEND, 7), SQ_KIND_CAPTURE);
	AssertEq("first part of the roll", SideQuest_PickKind(feasible, weights, SQ_KIND_NONE, 99), SQ_KIND_DEFEND);
	AssertEq("second part of the roll", SideQuest_PickKind(feasible, weights, SQ_KIND_NONE, 100), SQ_KIND_CAPTURE);
	AssertEq("the roll wraps", SideQuest_PickKind(feasible, weights, SQ_KIND_NONE, 200), SQ_KIND_DEFEND);
	AssertEq("negative roll", SideQuest_PickKind(feasible, weights, SQ_KIND_NONE, -2), SQ_KIND_DEFEND);
	weights[SQ_KIND_DEFEND] = 0;
	AssertEq("weight 0 never", SideQuest_PickKind(feasible, weights, SQ_KIND_NONE, 0), SQ_KIND_CAPTURE);
	feasible[SQ_KIND_REVERSE] = true;
	AssertEq("a kind past the 32nd", SideQuest_PickKind(feasible, weights, SQ_KIND_CAPTURE, 5), SQ_KIND_REVERSE);
}

void Test_ScaledCount()
{
	AssertEq("one human", SideQuest_ScaledCount(4, 1, 1, 20), 4);
	AssertEq("no humans", SideQuest_ScaledCount(4, 1, 0, 20), 4);
	AssertEq("five humans", SideQuest_ScaledCount(4, 1, 5, 20), 8);
	AssertEq("capped", SideQuest_ScaledCount(4, 1, 40, 20), 20);
	AssertEq("no cap", SideQuest_ScaledCount(4, 1, 40, 0), 43);
	AssertEq("at least one", SideQuest_ScaledCount(0, 0, 3, 0), 1);
}

void Test_CaptureStep()
{
	AssertTrue("owners alone", SideQuest_CaptureStep(1.0, 2, 0, 0.5) == 1.5);
	AssertTrue("contested", SideQuest_CaptureStep(1.0, 2, 1, 0.5) == 1.0);
	AssertTrue("enemy alone", SideQuest_CaptureStep(1.0, 0, 1, 0.5) == 1.0);
	AssertTrue("empty slips", SideQuest_CaptureStep(1.0, 0, 0, 1.0) == 0.5);
	AssertTrue("never below 0", SideQuest_CaptureStep(0.1, 0, 0, 1.0) == 0.0);
}

void Test_DefendStep()
{
	AssertTrue("guarded", SideQuest_DefendStep(50.0, 1, 3, 4.0, 1.0, 1.0) == 50.0);
	AssertTrue("two enemies", SideQuest_DefendStep(50.0, 0, 2, 4.0, 1.0, 0.5) == 46.0);
	AssertTrue("nobody", SideQuest_DefendStep(50.0, 0, 0, 4.0, 1.0, 0.5) == 49.5);
	AssertTrue("never below 0", SideQuest_DefendStep(1.0, 0, 5, 4.0, 1.0, 1.0) == 0.0);
}

void Test_MostCommonClass()
{
	int counts[10];
	AssertEq("none", SideQuest_MostCommonClass(counts), 0);
	counts[1] = 1;
	counts[6] = 3;
	counts[4] = 3;
	AssertEq("first of the most", SideQuest_MostCommonClass(counts), 4);
	counts[0] = 9;
	AssertEq("slot 0 ignored", SideQuest_MostCommonClass(counts), 4);
}

void Test_FormatClock()
{
	char out[16];
	SideQuest_FormatClock(247, out, sizeof(out));
	AssertStrEq("4:07", out, "4:07");
	SideQuest_FormatClock(-3, out, sizeof(out));
	AssertStrEq("negative", out, "0:00");
}

void Test_ChanceHits()
{
	AssertTrue("0 under 1", SideQuest_ChanceHits(1, 0));
	AssertFalse("99 at 99", SideQuest_ChanceHits(99, 99));
	AssertFalse("never at 0", SideQuest_ChanceHits(0, 0));
	AssertTrue("always at 100", SideQuest_ChanceHits(100, 99));
}

void Test_WaitsForPlayers()
{
	AssertTrue("PvP waits", SideQuest_WaitsForPlayers(true, false));
	AssertFalse("PvP round", SideQuest_WaitsForPlayers(false, false));
	AssertFalse("MvM setup keeps the flag up", SideQuest_WaitsForPlayers(true, true));
	AssertFalse("MvM wave", SideQuest_WaitsForPlayers(false, true));
}

// The numbers of sideQuestMinSeconds in packages/game-contract (#1990).
void Test_LeastSeconds()
{
	AssertEq("giant", SideQuest_LeastSeconds(SQ_KIND_GIANT), 1);
	AssertEq("buster", SideQuest_LeastSeconds(SQ_KIND_BUSTER), 1);
	AssertEq("escort", SideQuest_LeastSeconds(SQ_KIND_ESCORT), 3);
	AssertEq("quiz", SideQuest_LeastSeconds(SQ_KIND_QUIZ), 3);
}

void Test_GiantFresh()
{
	AssertFalse("the giant of #1990", SideQuest_GiantFresh(6627, 31878));
	AssertFalse("just under", SideQuest_GiantFresh(749, 1000));
	AssertTrue("three quarters", SideQuest_GiantFresh(750, 1000));
	AssertTrue("full", SideQuest_GiantFresh(31878, 31878));
	AssertTrue("overhealed", SideQuest_GiantFresh(1500, 1000));
	AssertFalse("dead", SideQuest_GiantFresh(0, 0));
}

void Test_Percent()
{
	AssertEq("half", SideQuest_Percent(12.5, 25.0), 50);
	AssertEq("over", SideQuest_Percent(30.0, 25.0), 100);
	AssertEq("none", SideQuest_Percent(5.0, 0.0), 0);
}

void Test_IsBlocked()
{
	char list[] = "deathrun, dr_, vsh_, Saxton";
	AssertTrue("map prefix", SideQuest_IsBlocked(list, "", "dr_lazytown"));
	AssertFalse("prefix only at the start", SideQuest_IsBlocked(list, "", "cp_dr_x"));
	AssertTrue("mode part", SideQuest_IsBlocked(list, "Freak|saxton hale", "arena_x"));
	AssertTrue("mode part, any case", SideQuest_IsBlocked(list, "DeathRun", "pl_x"));
	AssertTrue("Bunny Hop maps", SideQuest_IsBlocked("dm_,jump_,surf_,bhop_", "Bunny Hop|Bunny Hop", "bhop_kib"));
	AssertTrue("both racing modes", SideQuest_IsBlocked("slide,racing", "Kart Racing|kart-racing", "kr_x") && SideQuest_IsBlocked("slide,racing", "Team Racing|team-racing", "wacky_races_v2"));
	AssertTrue("every Hangout map, not only trade_", SideQuest_IsBlocked("trade_,hangout", "Hangout|hangout", "mre_highschool_a8d2"));
	AssertTrue("every Boss Fight map", SideQuest_IsBlocked("hangout,boss fight,minigame", "Boss Fight|boss-fight", "boss_jevil_v5"));
	AssertTrue("every Minigames map, not only arena_", SideQuest_IsBlocked("arena_,boss fight,minigame", "Minigames|minigames", "cp_hexagone"));
	AssertTrue("Gun Game", SideQuest_IsBlocked("minigame,gun game,bowling", "Gun Game|gun-game", "gg_x"));
	AssertTrue("The Hidden", SideQuest_IsBlocked("smash,the hidden,the hunted", "The Hidden|the-hidden", "hidden_x"));
	AssertFalse("MvM is on none of them", SideQuest_IsBlocked("gun game,bowling,smash,the hidden,the hunted", "MvM|MvM", "mvm_rottenburg"));
	AssertFalse("normal server", SideQuest_IsBlocked(list, "MvM|MvM", "mvm_rottenburg"));
	AssertFalse("empty list", SideQuest_IsBlocked("", "Deathrun", "dr_x"));
}

void Test_EscortMoves()
{
	AssertTrue("owner near", SideQuest_EscortMoves(1, false));
	AssertFalse("nobody near", SideQuest_EscortMoves(0, false));
	AssertFalse("at the goal", SideQuest_EscortMoves(2, true));
}

void Test_EscortGetsOn()
{
	AssertTrue("a step further", SideQuest_EscortGetsOn(900.0, 1000.0));
	AssertFalse("on the spot", SideQuest_EscortGetsOn(1000.0, 1000.0));
	AssertFalse("a jump against the wall", SideQuest_EscortGetsOn(990.0, 1000.0));
	AssertFalse("along the wall, away from the waypoint", SideQuest_EscortGetsOn(1060.0, 1000.0));
}

void Test_KindSetting()
{
	AssertEq("own wins", SideQuest_KindSetting(90, 180), 90);
	AssertEq("0 falls back", SideQuest_KindSetting(0, 180), 180);
}

void Test_SquadExtracted()
{
	AssertTrue("everyone in", SideQuest_SquadExtracted(3, 3));
	AssertFalse("one missing", SideQuest_SquadExtracted(2, 3));
	AssertFalse("nobody alive", SideQuest_SquadExtracted(0, 0));
}

void Test_LineAllowed()
{
	AssertEq("PvP default", SideQuest_LineAllowed(0, false), 3);
	AssertEq("MvM default", SideQuest_LineAllowed(0, true), 1);
	AssertEq("set", SideQuest_LineAllowed(5, true), 5);
}

void Test_LineCrossed()
{
	AssertTrue("straight over", SideQuest_LineCrossed(-10.0, 10.0, 0.0, 0.0, 200.0, 200.0));
	AssertFalse("walking back", SideQuest_LineCrossed(10.0, -10.0, 0.0, 0.0, 200.0, 200.0));
	AssertFalse("still before", SideQuest_LineCrossed(-20.0, -5.0, 0.0, 0.0, 200.0, 200.0));
	AssertFalse("around the end", SideQuest_LineCrossed(-10.0, 10.0, 250.0, 250.0, 200.0, 200.0));
	AssertTrue("other side, inside", SideQuest_LineCrossed(-10.0, 10.0, -150.0, -150.0, 200.0, 200.0));
}

void Test_LineResult()
{
	AssertEq("holding", SideQuest_LineResult(1, 3, false), 0);
	AssertEq("broken", SideQuest_LineResult(3, 3, false), -1);
	AssertEq("held", SideQuest_LineResult(2, 3, true), 1);
	AssertEq("broken at the bell", SideQuest_LineResult(1, 1, true), -1);
}

void Test_CritsKills()
{
	AssertEq("one enemy", SideQuest_CritsKills(1), 3);
	AssertEq("six enemies", SideQuest_CritsKills(6), 8);
	AssertEq("capped", SideQuest_CritsKills(40), 20);
}

void Test_CritsCond()
{
	AssertEq("auto on MvM", SideQuest_CritsCond(0, true), SQ_CRITS_FULL);
	AssertEq("auto on PvP", SideQuest_CritsCond(0, false), SQ_CRITS_MINI);
	AssertEq("crits on PvP", SideQuest_CritsCond(1, false), SQ_CRITS_FULL);
	AssertEq("mini on MvM", SideQuest_CritsCond(2, true), SQ_CRITS_MINI);
	AssertEq("unknown is auto", SideQuest_CritsCond(7, false), SQ_CRITS_MINI);
}

void Test_BarByte()
{
	AssertEq("down", SideQuest_BarByte(0, 500), 0);
	AssertEq("full", SideQuest_BarByte(500, 500), 255);
	AssertEq("overhealed", SideQuest_BarByte(700, 500), 255);
	AssertEq("half", SideQuest_BarByte(50, 100), 128);
	AssertEq("never 0 while standing", SideQuest_BarByte(1, 5000), 1);
}

void Test_BarLow()
{
	AssertTrue("25%", SideQuest_BarLow(25, 100));
	AssertFalse("26%", SideQuest_BarLow(26, 100));
	AssertFalse("down", SideQuest_BarLow(0, 100));
	AssertFalse("no max", SideQuest_BarLow(5, 0));
}

void Test_BarFree()
{
	AssertTrue("empty", SideQuest_BarFree(0, 0, false));
	AssertTrue("ours", SideQuest_BarFree(128, 128, false));
	AssertFalse("someone else's", SideQuest_BarFree(90, 128, false));
	AssertFalse("a Tank", SideQuest_BarFree(0, 0, true));
}

void Test_IsPurchase()
{
	AssertTrue("bought", SideQuest_IsPurchase(800, 400));
	AssertFalse("refund", SideQuest_IsPurchase(400, 800));
	AssertFalse("nothing", SideQuest_IsPurchase(400, 400));
}

void Test_MvMOnly()
{
	AssertTrue("giant", SideQuest_MvMOnly(SQ_KIND_GIANT));
	AssertTrue("money", SideQuest_MvMOnly(SQ_KIND_MONEY));
	AssertTrue("buster", SideQuest_MvMOnly(SQ_KIND_BUSTER));
	AssertTrue("noupgrades", SideQuest_MvMOnly(SQ_KIND_NOUPGRADES));
	AssertTrue("nest", SideQuest_MvMOnly(SQ_KIND_NEST));
	AssertFalse("medic also off MvM", SideQuest_MvMOnly(SQ_KIND_MEDIC));
	AssertFalse("a race", SideQuest_MvMOnly(SQ_KIND_HOTZONE));
	AssertFalse("crits also off MvM", SideQuest_MvMOnly(SQ_KIND_CRITS));
	AssertFalse("line", SideQuest_MvMOnly(SQ_KIND_LINE));
}

void Test_WayPercent()
{
	AssertEq("at the mark", SideQuest_WayPercent(2600.0, 2600.0, 600.0), 0);
	AssertEq("half way", SideQuest_WayPercent(2600.0, 1600.0, 600.0), 50);
	AssertEq("there", SideQuest_WayPercent(2600.0, 600.0, 600.0), 100);
	AssertEq("past it", SideQuest_WayPercent(2600.0, 100.0, 600.0), 100);
	AssertEq("walked away", SideQuest_WayPercent(2600.0, 3000.0, 600.0), 0);
	AssertEq("marked inside", SideQuest_WayPercent(500.0, 400.0, 600.0), 0);
}

void Test_MoneyResult()
{
	AssertEq("running", SideQuest_MoneyResult(2, 0, 3, false), 0);
	AssertEq("a pack lost", SideQuest_MoneyResult(5, 1, 3, false), -1);
	AssertEq("lost at the end", SideQuest_MoneyResult(5, 1, 3, true), -1);
	AssertEq("all picked", SideQuest_MoneyResult(5, 0, 3, true), 1);
	AssertEq("too few dropped", SideQuest_MoneyResult(2, 0, 3, true), -1);
	AssertEq("just enough", SideQuest_MoneyResult(3, 0, 3, true), 1);
}

void Test_IsRaceKind()
{
	AssertTrue("hot zone", SideQuest_IsRaceKind(SQ_KIND_HOTZONE));
	AssertTrue("crate", SideQuest_IsRaceKind(SQ_KIND_CRATE));
	AssertTrue("cart", SideQuest_IsRaceKind(SQ_KIND_CART));
	AssertTrue("target elimination", SideQuest_IsRaceKind(SQ_KIND_TARGET));
	AssertFalse("the quiz also runs for one team", SideQuest_IsRaceKind(SQ_KIND_QUIZ));
	AssertTrue("the quiz asks", SideQuest_IsAskKind(SQ_KIND_QUIZ));
	AssertTrue("the last quick kind asks", SideQuest_IsAskKind(SQ_KIND_REVERSE));
	AssertFalse("target does not ask", SideQuest_IsAskKind(SQ_KIND_TARGET));
	AssertFalse("capture is one team's", SideQuest_IsRaceKind(SQ_KIND_CAPTURE));
	AssertFalse("nest is RED's", SideQuest_IsRaceKind(SQ_KIND_NEST));
	AssertFalse("none", SideQuest_IsRaceKind(SQ_KIND_NONE));
	AssertEq("hotzone id", SideQuest_KindFromId("HotZone"), SQ_KIND_HOTZONE);
	AssertEq("crate id", SideQuest_KindFromId("crate"), SQ_KIND_CRATE);
}

void Test_RaceHolder()
{
	AssertEq("RED alone", SideQuest_RaceHolder(2, 0), SQ_TEAM_RED);
	AssertEq("BLU alone", SideQuest_RaceHolder(0, 1), SQ_TEAM_BLU);
	AssertEq("contested counts for nobody", SideQuest_RaceHolder(3, 1), 0);
	AssertEq("empty", SideQuest_RaceHolder(0, 0), 0);
}

void Test_RaceWinner()
{
	AssertEq("RED longer", SideQuest_RaceWinner(12.0, 7.5), SQ_TEAM_RED);
	AssertEq("BLU longer", SideQuest_RaceWinner(3.0, 40.0), SQ_TEAM_BLU);
	AssertEq("only BLU scored", SideQuest_RaceWinner(0.0, 1.0), SQ_TEAM_BLU);
	AssertEq("tie", SideQuest_RaceWinner(10.0, 10.0), 0);
	AssertEq("same whole seconds is a tie", SideQuest_RaceWinner(10.5, 10.0), 0);
	AssertEq("nobody scored", SideQuest_RaceWinner(0.0, 0.5), 0);
}

void Test_RaceFirstTo()
{
	AssertEq("nobody yet", SideQuest_RaceFirstTo(19.5, 12.0, 20.0), 0);
	AssertEq("RED there", SideQuest_RaceFirstTo(20.0, 12.0, 20.0), SQ_TEAM_RED);
	AssertEq("BLU there", SideQuest_RaceFirstTo(4.0, 20.5, 20.0), SQ_TEAM_BLU);
	AssertEq("both there, the higher", SideQuest_RaceFirstTo(20.0, 20.5, 20.0), SQ_TEAM_BLU);
}

void Test_RaceScoreText()
{
	char text[48];
	SideQuest_RaceScoreText(12.5, 7.0, text, sizeof(text));
	AssertStrEq("both scores", text, "RED 12 s / BLU 7 s");
	SideQuest_RaceScoreText(0.0, 0.0, text, sizeof(text));
	AssertStrEq("nothing yet", text, "RED 0 s / BLU 0 s");
}

void Test_MedicResult()
{
	AssertEq("down, time left", SideQuest_MedicResult(false, false, false), 0);
	AssertEq("never revived", SideQuest_MedicResult(false, false, true), -1);
	AssertEq("up, holding", SideQuest_MedicResult(true, true, false), 0);
	AssertEq("held", SideQuest_MedicResult(true, true, true), 1);
	AssertEq("fell again", SideQuest_MedicResult(true, false, false), -1);
	AssertEq("fell at the end", SideQuest_MedicResult(true, false, true), -1);
}

void Test_MedicMayRise()
{
	AssertFalse("nobody there", SideQuest_MedicMayRise(1, 0));
	AssertTrue("a helper", SideQuest_MedicMayRise(1, 1));
	AssertTrue("healed", SideQuest_MedicMayRise(20, 0));
}

void Test_NestResult()
{
	AssertEq("standing", SideQuest_NestResult(true, false), 0);
	AssertEq("destroyed", SideQuest_NestResult(false, false), 1);
	AssertEq("destroyed at the end", SideQuest_NestResult(false, true), 1);
	AssertEq("giant out", SideQuest_NestResult(true, true), -1);
}

void Test_NestGiantHealth()
{
	AssertEq("scout", SideQuest_NestGiantHealth(1), 1600);
	AssertEq("heavy", SideQuest_NestGiantHealth(6), 5000);
	AssertEq("medic has no giant model", SideQuest_NestGiantHealth(5), 0);
	AssertEq("none", SideQuest_NestGiantHealth(0), 0);
}

void Test_NestHidden()
{
	bool seen[3] = { true, false, false };
	float nearest[3] = { 900.0, 100.0, 300.0 };
	AssertEq("first unseen", SideQuest_NestHidden(seen, nearest, 3), 1);
	bool allSeen[3] = { true, true, true };
	AssertEq("farthest", SideQuest_NestHidden(allSeen, nearest, 3), 0);
	AssertEq("none", SideQuest_NestHidden(allSeen, nearest, 0), -1);
}

void Test_ClassHealth()
{
	AssertEq("scout", SideQuest_ClassHealth(1), 125);
	AssertEq("medic", SideQuest_ClassHealth(5), 150);
	AssertEq("heavy", SideQuest_ClassHealth(6), 300);
	AssertEq("out of range", SideQuest_ClassHealth(12), 125);
}
