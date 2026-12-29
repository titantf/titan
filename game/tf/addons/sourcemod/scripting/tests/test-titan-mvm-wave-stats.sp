// Tests of titan-mvm/wave-stats-pure.sp (#3587): who leaves in a wave and comes back in it keeps the
// kills, damage and healing from before, once, and nobody else gets them. The points a bot made for
// an AFK player are not theirs (#4249). Money picked up after the wave adds up per player (#4723).
// TF2's count of collected money (titan/mvm-cash.inc) gives each amount once.
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/mvm-cash>

#include "harness.sp"
#include "../titan-mvm/wave-stats-pure.sp"

#define ONE "76561190000000001"
#define TWO "76561190000000002"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm stats of a wave",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/wave-stats-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-wave-stats");
	Tests_Run("the stats from before the return count", Test_Back);
	Tests_Run("the score counts on", Test_Score);
	Tests_Run("two breaks in one wave, one of them before the stats were given back", Test_Twice);
	Tests_Run("they are given back once, to the same player", Test_Once);
	Tests_Run("the points of a bot are not the player's", Test_Bot);
	Tests_Run("who leaves while a bot plays keeps their own points", Test_BotLeaves);
	Tests_Run("money after the wave adds up per player", Test_LateCash);
	Tests_Run("collected money counts once", Test_CashSince);
	Tests_End();
}

void Test_Back()
{
	StringMap left = new StringMap();
	WaveStats before, after;
	before.kills = 1;
	before.assists = 2;
	before.deaths = 3;
	before.damage = 4;
	before.giantDamage = 5;
	before.giantKills = 6;
	before.tankDamage = 7;
	before.healing = 8;
	before.cash = 9;
	before.canteens = 10;
	WaveStats_Leaves(left, ONE, before, 0);
	after.kills = 100;
	WaveStats_ComesBack(left, ONE, after);
	AssertEq("kills", after.kills, 101);
	AssertEq("assists", after.assists, 2);
	AssertEq("deaths", after.deaths, 3);
	AssertEq("damage", after.damage, 4);
	AssertEq("giant damage", after.giantDamage, 5);
	AssertEq("giant kills", after.giantKills, 6);
	AssertEq("tank damage", after.tankDamage, 7);
	AssertEq("healing", after.healing, 8);
	AssertEq("cash", after.cash, 9);
	AssertEq("canteens", after.canteens, 10);
	delete left;
}

void Test_Score()
{
	StringMap left = new StringMap();
	WaveStats before, after;
	before.scoreStart = 50;
	WaveStats_Leaves(left, ONE, before, 80);
	WaveStats_ComesBack(left, ONE, after);
	// 30 points before, 5 after.
	AssertEq("points of the wave", 5 - after.scoreStart, 35);
	delete left;
}

void Test_Twice()
{
	StringMap left = new StringMap();
	WaveStats first, second, third;
	first.damage = 100;
	WaveStats_Leaves(left, ONE, first, 10);
	second.damage = 20;
	WaveStats_Leaves(left, ONE, second, 2);
	WaveStats_ComesBack(left, ONE, third);
	AssertEq("damage", third.damage, 120);
	AssertEq("points of the wave", 0 - third.scoreStart, 12);
	delete left;
}

void Test_Bot()
{
	WaveStats stats;
	stats.scoreStart = 50;
	AssertEq("before the bot", WaveStats_Points(stats, 80), 30);
	WaveStats_BotStops(stats, 80);
	AssertEq("a stop without a start changes nothing", WaveStats_Points(stats, 80), 30);
	WaveStats_BotStarts(stats, 80);
	AssertEq("the bot scores", WaveStats_Points(stats, 200), 30);
	WaveStats_BotStarts(stats, 200);
	AssertEq("a second start changes nothing", WaveStats_Points(stats, 200), 30);
	WaveStats_BotStops(stats, 200);
	AssertEq("the player is back", WaveStats_Points(stats, 200), 30);
	AssertEq("and scores", WaveStats_Points(stats, 210), 40);
	WaveStats_BotStarts(stats, 210);
	AssertEq("the score starts again from 0", WaveStats_Points(stats, 0), 0);
	WaveStats_BotStops(stats, 0);
	AssertEq("and nothing is below 0", WaveStats_Points(stats, 0), 0);
}

void Test_BotLeaves()
{
	StringMap left = new StringMap();
	WaveStats before, after;
	before.scoreStart = 50;
	WaveStats_BotStarts(before, 80);
	WaveStats_Leaves(left, ONE, before, 500);
	WaveStats_ComesBack(left, ONE, after);
	AssertEq("points of the wave", WaveStats_Points(after, 5), 35);
	AssertFalse("they are back themselves", after.bot);
	delete left;
}

void Test_LateCash()
{
	StringMap late = new StringMap();
	int cash;
	WaveStats_LateCash(late, ONE, 25);
	WaveStats_LateCash(late, TWO, 5);
	WaveStats_LateCash(late, ONE, 50);
	WaveStats_LateCash(late, ONE, 0);
	late.GetValue(ONE, cash);
	AssertEq("both packs", cash, 75);
	late.GetValue(TWO, cash);
	AssertEq("the other player", cash, 5);
	WaveStats_LateCash(late, "76561190000000003", 0);
	AssertEq("nobody without money", late.Size, 2);
	delete late;
}

void Test_CashSince()
{
	int seen = -1;
	AssertEq("what was there before the first look is not new", Titan_MvmCashSince(seen, 500), 0);
	AssertEq("a pack", Titan_MvmCashSince(seen, 550), 50);
	AssertEq("nothing since", Titan_MvmCashSince(seen, 550), 0);
	AssertEq("a new try starts from 0", Titan_MvmCashSince(seen, 0), 0);
	AssertEq("and counts on", Titan_MvmCashSince(seen, 30), 30);
	AssertEq("a new try with money already", Titan_MvmCashSince(seen, 20), 20);
}

void Test_Once()
{
	StringMap left = new StringMap();
	WaveStats before, other, after, again;
	before.healing = 300;
	WaveStats_Leaves(left, ONE, before, 0);
	WaveStats_ComesBack(left, TWO, other);
	AssertEq("another player", other.healing, 0);
	WaveStats_ComesBack(left, ONE, after);
	AssertEq("the player", after.healing, 300);
	WaveStats_ComesBack(left, ONE, again);
	AssertEq("a second time", again.healing, 0);
	delete left;
}
