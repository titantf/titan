// Tests of titan-mvm's pure robot scaling (titan-mvm/scale-pure.sp, #615, #1073, #1464): the cut
// per defender, which robots of a wave stay, the most alive at once, the wave bar entries that may
// be cut, the SpawnCount of a popfile line, when health grows with the upgrade spend (#1640), the
// health of a tank and of a very strong robot on x1000, and the difficulty of a mission (include/titan/difficulty.inc). Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>

#include <titan/difficulty>
#include "harness.sp"
#include "../titan-mvm/scale-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/scale-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm");
	Tests_Run("Scale_Cut", Test_Cut);
	Tests_Run("Scale_KeepPercent", Test_KeepPercent);
	Tests_Run("Scale_Kept", Test_Kept);
	Tests_Run("Scale_Keeps", Test_Keeps);
	Tests_Run("Scale_KindStay", Test_KindStay);
	Tests_Run("Scale_AliveCap", Test_AliveCap);
	Tests_Run("Scale_OwnLimit (#2084)", Test_OwnLimit);
	Tests_Run("Scale_RoomLimit (#2195)", Test_RoomLimit);
	Tests_Run("Scale_ComesBack (#2084)", Test_ComesBack);
	Tests_Run("Scale_CanCut", Test_CanCut);
	Tests_Run("Scale_SpawnCountOf", Test_SpawnCountOf);
	Tests_Run("Scale_ProgressRuns (#139, #1640)", Test_ProgressRuns);
	Tests_Run("Scale_Extra and Scale_TierDamage (#1464)", Test_Extra);
	Tests_Run("Scale_TankHealth and Scale_KeepShare (#1464)", Test_TankHealth);
	Tests_Run("Scale_BigHealth (#1855)", Test_BigHealth);
	Tests_Run("Scale_TeamHealth and Scale_BossHealth (#6343)", Test_TeamHealth);
	Tests_Run("Scale_TankLimit and Scale_TankRate (#1698)", Test_TankLimit);
	Tests_Run("Scale_SpentAfter (#2710)", Test_SpentAfter);
	Tests_Run("Scale_Drop", Test_Drop);
	Tests_Run("Scale_CheckpointAfter", Test_CheckpointAfter);
	Tests_Run("Titan_TierOfWord and Titan_TierName (#1464)", Test_TierOfWord);
	Tests_Run("Titan_MissionTier (#1464)", Test_MissionTier);
	Tests_Run("Titan_TierFactor without titan-mvm (#1464)", Test_TierFactor);
	Tests_End();
}

void Test_ProgressRuns()
{
	// mode, Machine Attacks map, x1000, the x1000 setting, extended upgrades
	AssertFalse("0: a Machine Attacks map", Scale_ProgressRuns(0, true, false, false, false));
	AssertFalse("0: the extended upgrades", Scale_ProgressRuns(0, false, false, false, true));
	AssertFalse("0: x1000", Scale_ProgressRuns(0, false, true, true, false));
	AssertTrue("1: a Machine Attacks map", Scale_ProgressRuns(1, true, false, false, false));
	AssertFalse("1: another map with TF2's own upgrades", Scale_ProgressRuns(1, false, false, false, false));
	AssertTrue("1: another map with the extended upgrades", Scale_ProgressRuns(1, false, false, false, true));
	AssertTrue("1: x1000", Scale_ProgressRuns(1, false, true, true, false));
	AssertFalse("1: x1000 with its setting off", Scale_ProgressRuns(1, false, true, false, false));
	AssertTrue("1: x1000 with the extended upgrades", Scale_ProgressRuns(1, false, true, true, true));
	AssertFalse("1: the x1000 setting also counts for the extended upgrades", Scale_ProgressRuns(1, false, true, false, true));
	AssertTrue("2: every map", Scale_ProgressRuns(2, false, false, false, false));
	AssertTrue("2: x1000 with its setting off", Scale_ProgressRuns(2, false, true, false, false));
}

static int Hundredths(float value)
{
	return RoundToNearest(value * 100.0);
}

void Test_Cut()
{
	AssertEq("1 defender: half", Hundredths(Scale_Cut(1, 10.0)), 50);
	AssertEq("3 defenders: 70%", Hundredths(Scale_Cut(3, 10.0)), 70);
	AssertEq("5 defenders: 90%", Hundredths(Scale_Cut(5, 10.0)), 90);
	AssertEq("6 defenders: as designed", Hundredths(Scale_Cut(6, 10.0)), 100);
	AssertEq("10 defenders: no cut", Hundredths(Scale_Cut(10, 10.0)), 100);
	AssertEq("nobody: no cut", Hundredths(Scale_Cut(0, 10.0)), 100);
	AssertEq("x1000, 1 defender: 30%", Hundredths(Scale_Cut(1, 14.0)), 30);
	AssertEq("x1000, 3 defenders: 58%", Hundredths(Scale_Cut(3, 14.0)), 58);
	AssertEq("x1000 MvM servers, 1 defender: 15%", Hundredths(Scale_Cut(1, 17.0)), 15);
	AssertEq("x1000 MvM servers, 2 defenders: 32%", Hundredths(Scale_Cut(2, 17.0)), 32);
	AssertEq("never under a tenth", Hundredths(Scale_Cut(1, 20.0)), 10);
	AssertEq("0 percent: no cut", Hundredths(Scale_Cut(2, 0.0)), 100);
}

void Test_KeepPercent()
{
	AssertEq("1 defender", Scale_KeepPercent(1, 10.0), 50);
	AssertEq("3 defenders", Scale_KeepPercent(3, 10.0), 70);
	AssertEq("6 defenders", Scale_KeepPercent(6, 10.0), 100);
	AssertEq("floor", Scale_KeepPercent(1, 15.0), 25);
	AssertEq("off", Scale_KeepPercent(1, 0.0), 100);
}

void Test_Kept()
{
	AssertEq("10 at 50%", Scale_Kept(10, 50), 5);
	AssertEq("9 at 50% rounds up", Scale_Kept(9, 50), 5);
	AssertEq("1 at 25% still spawns", Scale_Kept(1, 25), 1);
	AssertEq("none", Scale_Kept(0, 50), 0);
	AssertEq("74 at 70%", Scale_Kept(74, 70), 52);
	AssertEq("1000 at 50% (Machine Attacks)", Scale_Kept(1000, 50), 500);
	AssertEq("all at 100%", Scale_Kept(37, 100), 37);
}

void Test_Keeps()
{
	int totals[] = { 1, 2, 3, 7, 10, 24, 40, 100, 1000 };
	int keeps[] = { 25, 33, 50, 70, 90, 100 };
	for (int t = 0; t < sizeof(totals); t++)
	{
		for (int k = 0; k < sizeof(keeps); k++)
		{
			int stay = 0;
			for (int index = 0; index < totals[t]; index++)
			{
				if (Scale_Keeps(index, totals[t], keeps[k]))
				{
					stay++;
				}
			}
			char name[64];
			FormatEx(name, sizeof(name), "%d robots at %d%%: as many stay as Scale_Kept", totals[t], keeps[k]);
			AssertEq(name, stay, Scale_Kept(totals[t], keeps[k]));
			FormatEx(name, sizeof(name), "%d robots at %d%%: the first stays", totals[t], keeps[k]);
			AssertTrue(name, Scale_Keeps(0, totals[t], keeps[k]));
		}
	}
	// 50%: every other robot, from the first.
	AssertTrue("50%: 1st stays", Scale_Keeps(0, 10, 50));
	AssertFalse("50%: 2nd is cut", Scale_Keeps(1, 10, 50));
	AssertTrue("50%: 3rd stays", Scale_Keeps(2, 10, 50));
	AssertFalse("50%: 10th is cut", Scale_Keeps(9, 10, 50));
	AssertTrue("past the wave's count: stays", Scale_Keeps(10, 10, 50));
	AssertTrue("100%: all stay", Scale_Keeps(5, 10, 100));
}

void Test_KindStay()
{
	AssertEq("wave start: Scale_Kept", Scale_KindStay(10, 0, 0, 50), 5);
	AssertEq("same percent mid-wave: unchanged", Scale_KindStay(10, 4, 2, 50), 5);
	AssertEq("50% to 100% after 4 (2 stayed): 2 + 6", Scale_KindStay(10, 4, 2, 100), 8);
	AssertEq("all spawned: what stayed", Scale_KindStay(10, 10, 5, 100), 5);
	AssertEq("spawned past the count", Scale_KindStay(10, 12, 5, 100), 5);
	// Mid-wave rises: the robots Scale_Keeps keeps from `spawned` on are exactly the rest.
	int keeps[] = { 25, 50, 70, 90, 100 };
	for (int from = 0; from < sizeof(keeps); from++)
	{
		for (int to = from; to < sizeof(keeps); to++)
		{
			for (int spawned = 0; spawned <= 24; spawned++)
			{
				int kept = 0;
				for (int index = 0; index < spawned; index++)
				{
					if (Scale_Keeps(index, 24, keeps[from]))
					{
						kept++;
					}
				}
				int stay = kept;
				for (int index = spawned; index < 24; index++)
				{
					if (Scale_Keeps(index, 24, keeps[to]))
					{
						stay++;
					}
				}
				char name[80];
				FormatEx(name, sizeof(name), "24 robots, %d%% to %d%% after %d", keeps[from], keeps[to], spawned);
				AssertEq(name, Scale_KindStay(24, spawned, kept, keeps[to]), stay);
			}
		}
	}
	// A rise never shows fewer robots than before it.
	AssertTrue("a rise never takes robots off", Scale_KindStay(24, 7, 4, 90) >= Scale_KindStay(24, 7, 4, 50));
}

void Test_AliveCap()
{
	AssertEq("1 defender: 11 of 22", Scale_AliveCap(22, 1, 10.0, 0), 11);
	AssertEq("3 defenders: 16 of 22", Scale_AliveCap(22, 3, 10.0, 0), 16);
	AssertEq("5 defenders: 20 of 22", Scale_AliveCap(22, 5, 10.0, 0), 20);
	AssertEq("6 defenders: 22", Scale_AliveCap(22, 6, 10.0, 0), 22);
	AssertEq("the biggest group still fits", Scale_AliveCap(22, 1, 10.0, 13), 13);
	AssertEq("never over the server's limit", Scale_AliveCap(22, 1, 10.0, 46), 22);
	AssertEq("never under 1", Scale_AliveCap(2, 1, 10.0, 0), 1);
	AssertEq("no limit set", Scale_AliveCap(0, 1, 10.0, 0), 0);
}

void Test_OwnLimit()
{
	AssertEq("a mission puts back a cut", Scale_OwnLimit(15, 22), 22);
	AssertEq("TF2's default", Scale_OwnLimit(22, 22), 22);
	AssertEq("a mission with a higher limit", Scale_OwnLimit(24, 22), 24);
	AssertEq("no limit set", Scale_OwnLimit(0, 22), 0);
	AssertEq("a group of 16 fits again with 2 defenders", Scale_AliveCap(Scale_OwnLimit(15, 22), 2, 10.0, 17), 17);
}

void Test_RoomLimit()
{
	AssertEq("32 places, 10 players", Scale_RobotPlaces(32, 10, 22), 22);
	AssertEq("32 places, 6 players", Scale_RobotPlaces(32, 6, 22), 26);
	AssertEq("never under TF2's own limit", Scale_RobotPlaces(24, 10, 22), 22);
	AssertEq("a mission that asks for 50", Scale_RoomLimit(50, 22, 21), 22);
	AssertEq("a mission that asks for 26", Scale_RoomLimit(26, 22, 13), 22);
	AssertEq("a group of 20 next to 5 support robots still fits", Scale_RoomLimit(50, 22, 26), 26);
	AssertEq("never over the mission's limit", Scale_RoomLimit(26, 22, 40), 26);
	AssertEq("a limit under the places stays", Scale_RoomLimit(22, 22, 1000), 22);
	AssertEq("no mission file to read: the players' places stay free (#5834)", Scale_RoomLimit(50, 22, SCALE_LEAST_UNKNOWN), 22);
	AssertEq("the same with support robots alive", Scale_RoomLimit(50, 22, SCALE_LEAST_UNKNOWN + 5), 22);
}

void Test_ComesBack()
{
	AssertTrue("support", Scale_ComesBack(MVM_CLASS_FLAG_SUPPORT));
	AssertTrue("limited support", Scale_ComesBack(MVM_CLASS_FLAG_NORMAL | MVM_CLASS_FLAG_SUPPORT_LIMITED));
	AssertTrue("mission (sentry buster, sniper, spy, engineer)", Scale_ComesBack(MVM_CLASS_FLAG_MISSION));
	AssertTrue("plain and support of one icon", Scale_ComesBack(MVM_CLASS_FLAG_NORMAL | MVM_CLASS_FLAG_SUPPORT));
	AssertFalse("plain robot", Scale_ComesBack(MVM_CLASS_FLAG_NORMAL));
	AssertFalse("giant", Scale_ComesBack(MVM_CLASS_FLAG_NORMAL | MVM_CLASS_FLAG_MINIBOSS));
	// Onsen Onslaught wave 4: a group of 10 next to 6 support robots and 3 spies.
	AssertTrue("2 defenders: it did not fit", 9 + 10 > Scale_AliveCap(22, 2, 10.0, 10 + 1));
	AssertEq("2 defenders: it fits", Scale_AliveCap(22, 2, 10.0, 10 + 1 + 9), 20);
	AssertEq("never over the server's limit", Scale_AliveCap(22, 2, 10.0, 10 + 1 + 14), 22);
}

void Test_CanCut()
{
	AssertTrue("plain robot", Scale_CanCut(MVM_CLASS_FLAG_NORMAL));
	AssertTrue("plain crit robot", Scale_CanCut(MVM_CLASS_FLAG_NORMAL | MVM_CLASS_FLAG_ALWAYSCRIT));
	AssertFalse("giant or tank", Scale_CanCut(MVM_CLASS_FLAG_NORMAL | MVM_CLASS_FLAG_MINIBOSS));
	AssertFalse("support", Scale_CanCut(MVM_CLASS_FLAG_SUPPORT));
	AssertFalse("plain and support of one icon", Scale_CanCut(MVM_CLASS_FLAG_NORMAL | MVM_CLASS_FLAG_SUPPORT));
	AssertFalse("mission (sentry buster, sniper, spy, engineer)", Scale_CanCut(MVM_CLASS_FLAG_MISSION));
	AssertFalse("limited support", Scale_CanCut(MVM_CLASS_FLAG_NORMAL | MVM_CLASS_FLAG_SUPPORT_LIMITED));
	AssertFalse("no flags", Scale_CanCut(0));
}

void Test_SpawnCountOf()
{
	AssertEq("plain", Scale_SpawnCountOf("SpawnCount 4"), 4);
	AssertEq("tabs, quotes, comment", Scale_SpawnCountOf("\t\t\"SpawnCount\"\t\"12\" // twelve"), 12);
	AssertEq("any case", Scale_SpawnCountOf("  spawncount 3"), 3);
	AssertEq("other key", Scale_SpawnCountOf("TotalCount 40"), 0);
	AssertEq("commented out", Scale_SpawnCountOf("// SpawnCount 9"), 0);
	AssertEq("empty", Scale_SpawnCountOf(""), 0);
	AssertEq("no number", Scale_SpawnCountOf("SpawnCount"), 0);
}

void Test_Extra()
{
	AssertEq("1 defender: nothing", Hundredths(Scale_Extra(1, 5.0)), 100);
	AssertEq("6 defenders: nothing", Hundredths(Scale_Extra(6, 5.0)), 100);
	AssertEq("7 defenders", Hundredths(Scale_Extra(7, 5.0)), 105);
	AssertEq("10 defenders", Hundredths(Scale_Extra(10, 10.0)), 140);
	AssertEq("off", Hundredths(Scale_Extra(10, 0.0)), 100);
	AssertEq("normal mission: no more damage", Hundredths(Scale_TierDamage(1.0)), 100);
	AssertEq("expert: x1.5 health, x1.25 damage", Hundredths(Scale_TierDamage(1.5)), 125);
	AssertEq("666: x2 health, x1.5 damage", Hundredths(Scale_TierDamage(2.0)), 150);
}

void Test_TankHealth()
{
	AssertEq("20,000 at x12, tank x1.5", Scale_TankHealth(20000.0, 12.0, 1.5), 360000);
	AssertEq("tank factor 1: TF2's own", Scale_TankHealth(20000.0, 12.0, 1.0), 240000);
	AssertEq("at least 1", Scale_TankHealth(0.0, 12.0, 1.5), 1);
	AssertEq("at most 100,000,000", Scale_TankHealth(90000000.0, 12.0, 1.5), 100000000);
	AssertEq("half stays half", Scale_KeepShare(180000, 360000, 400000), 200000);
	AssertEq("full stays full", Scale_KeepShare(360000, 360000, 400000), 400000);
	AssertEq("down too", Scale_KeepShare(300000, 400000, 200000), 150000);
	AssertEq("never dead by it", Scale_KeepShare(1, 400000, 1000), 1);
	AssertEq("no old maximum: full", Scale_KeepShare(5, 0, 1000), 1000);
}

void Test_BigHealth()
{
	AssertEq("a plain robot takes the whole factor", Scale_BigHealth(300.0, 6.0, 10000.0, 25.0), 1800);
	AssertEq("so does one at the limit", Scale_BigHealth(10000.0, 6.0, 10000.0, 25.0), 60000);
	AssertEq("above it a quarter of the factor", Scale_BigHealth(125000.0, 6.0, 10000.0, 25.0), 232500);
	AssertEq("never under the mission's own health", Scale_BigHealth(50000.0, 2.0, 10000.0, 25.0), 60000);
	AssertEq("a factor under 1 counts for all of it", Scale_BigHealth(50000.0, 0.5, 10000.0, 25.0), 25000);
	AssertEq("a share of 100 changes nothing", Scale_BigHealth(50000.0, 6.0, 10000.0, 100.0), 300000);
	AssertEq("0 is off", Scale_BigHealth(50000.0, 6.0, 0.0, 25.0), 300000);
	AssertEq("at least 1", Scale_BigHealth(0.0, 6.0, 10000.0, 25.0), 1);
}

void Test_TeamHealth()
{
	AssertEq("nobody", RoundToNearest(Scale_TeamHealth(0, 2, 50.0, 1.3) * 100.0), 100);
	AssertEq("one player", RoundToNearest(Scale_TeamHealth(1, 2, 50.0, 1.3) * 100.0), 100);
	AssertEq("two players, a 666 mission", RoundToNearest(Scale_TeamHealth(2, 2, 50.0, 2.0) * 100.0), 100);
	AssertEq("three, advanced", RoundToNearest(Scale_TeamHealth(3, 2, 50.0, 1.3) * 100.0), 165);
	AssertEq("six, normal", RoundToNearest(Scale_TeamHealth(6, 2, 50.0, 1.0) * 100.0), 300);
	AssertEq("six, expert", RoundToNearest(Scale_TeamHealth(6, 2, 50.0, 1.5) * 100.0), 400);
	AssertEq("ten, advanced", RoundToNearest(Scale_TeamHealth(10, 2, 50.0, 1.3) * 100.0), 620);
	AssertEq("0 percent is off", RoundToNearest(Scale_TeamHealth(10, 2, 0.0, 1.3) * 100.0), 100);
	AssertEq("a plain robot", Scale_BossHealth(300.0, 3.6, 10000.0), 1080);
	AssertEq("one at the limit", Scale_BossHealth(10000.0, 3.6, 10000.0), 36000);
	AssertEq("a boss of 40,000 keeps its health", Scale_BossHealth(40000.0, 3.6, 10000.0), 40000);
	AssertEq("until a robot at the limit has more", Scale_BossHealth(40000.0, 6.0, 10000.0), 60000);
	AssertEq("a boss of 90,000 for ten", Scale_BossHealth(90000.0, 6.2, 10000.0), 90000);
	AssertEq("a factor of 1", Scale_BossHealth(40000.0, 1.0, 10000.0), 40000);
	AssertEq("no limit", Scale_BossHealth(40000.0, 2.0, 0.0), 80000);
}

void Test_TankLimit()
{
	AssertEq("8 defenders, nothing known", Scale_TankLimit(8, 0.0, 278.0, 0.0), 15000000);
	AssertEq("one defender", Scale_TankLimit(1, 0.0, 278.0, 0.0), 1875000);
	AssertEq("nobody counts as one", Scale_TankLimit(0, 0.0, 0.0, 0.0), 1875000);
	AssertEq("a strong team: still 15,000,000", Scale_TankLimit(8, 1000000.0, 278.0, 0.0), 15000000);
	AssertEq("a weaker team: what it can do", Scale_TankLimit(8, 10000.0, 100.0, 0.0), 600000);
	AssertEq("less the other tanks", Scale_TankLimit(8, 10000.0, 100.0, 200000.0), 400000);
	AssertEq("never under a fifth", Scale_TankLimit(8, 10000.0, 100.0, 900000.0), 120000);
	AssertEq("way not known: the fixed limit", Scale_TankLimit(8, 10000.0, 0.0, 0.0), 15000000);
	AssertEq("13,000,000 in 130 s", RoundToNearest(Scale_TankRate(13000000.0, 130)), 100000);
	AssertEq("a short fight counts as 10 s", RoundToNearest(Scale_TankRate(1000000.0, 2)), 100000);
}

void Test_TierOfWord()
{
	AssertEq("norm", Titan_TierOfWord("norm", 0), TitanTier_Normal);
	AssertEq("easy", Titan_TierOfWord("easy", 1), TitanTier_Normal);
	AssertEq("2int", Titan_TierOfWord("2int", 1), TitanTier_Intermediate);
	AssertEq("advanced2", Titan_TierOfWord("advanced2", 0), TitanTier_Advanced);
	AssertEq("EXP", Titan_TierOfWord("EXP", 0), TitanTier_Expert);
	AssertEq("666 in front", Titan_TierOfWord("666", 0), TitanTier_666);
	AssertEq("666 later", Titan_TierOfWord("666", 1), -1);
	AssertEq("another number", Titan_TierOfWord("41", 0), -1);
	AssertEq("another word", Titan_TierOfWord("internal", 0), -1);
	AssertEq("empty", Titan_TierOfWord("", 0), -1);
	char name[16];
	Titan_TierName(TitanTier_Expert, name, sizeof(name));
	AssertStrEq("name", name, "expert");
	Titan_TierName(TitanTier_Count, name, sizeof(name));
	AssertStrEq("no name past the last", name, "none");
}

void Test_MissionTier()
{
	AssertEq("after the map's name", Titan_MissionTier("mvm_decoy_expert1", "mvm_decoy"), TitanTier_Expert);
	AssertEq("a title", Titan_MissionTier("mvm_alps_int_siege_of_the_week", "mvm_alps"), TitanTier_Intermediate);
	AssertEq("666 in front", Titan_MissionTier("mvm_alps_666_hell", "mvm_alps"), TitanTier_666);
	AssertEq("666 later", Titan_MissionTier("mvm_alps_adv_666_hell", "mvm_alps"), TitanTier_Advanced);
	AssertEq("no difficulty in the name", Titan_MissionTier("mvm_decoy", "mvm_decoy"), TitanTier_Normal);
	AssertEq("TF2's Mannhattan", Titan_MissionTier("mvm_mannhattan", "mvm_mannhattan"), TitanTier_Intermediate);
	AssertEq("TF2's Rottenburg", Titan_MissionTier("mvm_rottenburg", "mvm_rottenburg"), TitanTier_Intermediate);
	AssertEq("TF2's Mannworks ironman", Titan_MissionTier("mvm_mannworks_ironman", "mvm_mannworks"), TitanTier_Advanced);
	AssertEq("TF2's Ghost Town", Titan_MissionTier("mvm_ghost_town", "mvm_ghost_town"), TitanTier_666);
	AssertEq("another map's mission", Titan_MissionTier("mvm_coaltown_advanced", "mvm_decoy"), TitanTier_Advanced);
	AssertEq("empty", Titan_MissionTier("", "mvm_decoy"), TitanTier_Normal);
}

void Test_SpentAfter()
{
	AssertEq("one upgrade sold", Scale_SpentAfter(5000, 400), 4600);
	AssertEq("all of it back", Scale_SpentAfter(5000, 5000), 0);
	AssertEq("more back than was seen spent", Scale_SpentAfter(300, 5000), 0);
}

void Test_Drop()
{
	AssertEq("an upgrade", Scale_Drop(5000, 4600), 400);
	AssertEq("cash came in", Scale_Drop(4600, 5000), 0);
	AssertEq("nothing seen yet", Scale_Drop(SCALE_NO_CASH, 5000), 0);
	AssertEq("nothing seen yet, below 0 after a lost wave", Scale_Drop(SCALE_NO_CASH, -23000), 0);
	AssertEq("-1 is an amount too", Scale_Drop(-1, -400), 399);
}

void Test_CheckpointAfter()
{
	AssertEq("a class change leaves the checkpoint", Scale_CheckpointAfter(3000, 500, false), 3000);
	AssertEq("a full refund changes it too", Scale_CheckpointAfter(3000, 500, true), 500);
	AssertEq("bought after the checkpoint", Scale_CheckpointAfter(300, 500, true), 300);
}

void Test_TierFactor()
{
	if (FindConVar("titan_mvm_difficulty_expert") != null)
	{
		// titan-mvm runs here: its ConVar counts, not the default.
		AssertTrue("the ConVar's value", Titan_TierFactor(TitanTier_Expert) == FindConVar("titan_mvm_difficulty_expert").FloatValue);
		return;
	}
	AssertEq("normal", Hundredths(Titan_TierFactor(TitanTier_Normal)), 100);
	AssertEq("intermediate", Hundredths(Titan_TierFactor(TitanTier_Intermediate)), 115);
	AssertEq("advanced", Hundredths(Titan_TierFactor(TitanTier_Advanced)), 130);
	AssertEq("expert", Hundredths(Titan_TierFactor(TitanTier_Expert)), 150);
	AssertEq("666", Hundredths(Titan_TierFactor(TitanTier_666)), 200);
	AssertEq("no such difficulty", Hundredths(Titan_TierFactor(TitanTier_Count)), 100);
}
