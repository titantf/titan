// Tests of titan-mvm's pure robot scaling (titan-mvm/scale-pure.sp, #615, #1073, #1464): the cut
// per defender, which robots of a wave stay, the most alive at once, the wave bar entries that may
// be cut, the SpawnCount of a popfile line, the health of a tank on x1000, and the difficulty of a
// mission (include/titan/difficulty.inc). Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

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
	Tests_Run("Scale_CanCut", Test_CanCut);
	Tests_Run("Scale_SpawnCountOf", Test_SpawnCountOf);
	Tests_Run("Scale_Extra and Scale_TierDamage (#1464)", Test_Extra);
	Tests_Run("Scale_TankHealth and Scale_KeepShare (#1464)", Test_TankHealth);
	Tests_Run("Titan_TierOfWord and Titan_TierName (#1464)", Test_TierOfWord);
	Tests_Run("Titan_MissionTier (#1464)", Test_MissionTier);
	Tests_Run("Titan_TierFactor without titan-mvm (#1464)", Test_TierFactor);
	Tests_End();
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
	AssertEq("never under a quarter", Hundredths(Scale_Cut(1, 15.0)), 25);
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
	AssertEq("no difficulty in the name", Titan_MissionTier("mvm_mannhattan", "mvm_mannhattan"), TitanTier_Normal);
	AssertEq("another map's mission", Titan_MissionTier("mvm_coaltown_advanced", "mvm_decoy"), TitanTier_Advanced);
	AssertEq("empty", Titan_MissionTier("", "mvm_decoy"), TitanTier_Normal);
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
