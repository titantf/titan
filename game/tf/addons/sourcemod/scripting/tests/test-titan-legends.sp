// Tests of titan-legends' pure fight logic (titan-legends/pure.sp): API class
// and power keys, robot models, weapon slots, legend ids, the legend a server
// spawns, the per-hit cap and the health a kill reports. Run by
// `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>

#include <titan/difficulty>
#include "harness.sp"
#include "../titan-legends/pure.sp"
#include "../titan-legends/pure-scale.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-legends",
	author = "Titan",
	description = "SourceMod tests of titan-legends/pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-legends");
	Tests_Run("Legends_ClassFromKey", Test_ClassFromKey);
	Tests_Run("Legends_PowerFromKey", Test_PowerFromKey);
	Tests_Run("Legends_MimicPower", Test_MimicPower);
	Tests_Run("Legends_RobotModel", Test_RobotModel);
	Tests_Run("Legends_ClassBaseHealth", Test_ClassBaseHealth);
	Tests_Run("Legends_WeaponSlot", Test_WeaponSlot);
	Tests_Run("Legends_IsObjectId", Test_IsObjectId);
	Tests_Run("Legends_PickIndex", Test_PickIndex);
	Tests_Run("Legends_CapHit and Legends_Credit", Test_CapAndCredit);
	Tests_Run("Legends_RobotHealth", Test_RobotHealth);
	Tests_Run("Legends_Remaining", Test_Remaining);
	Tests_Run("Legends_RespawnDue", Test_RespawnDue);
	Tests_Run("Legends_IsPlayCode", Test_IsPlayCode);
	Tests_Run("Legends_ScaledRobotHealth", Test_ScaledRobotHealth);
	Tests_Run("Legends_X1000Factor and Legends_PlayHealth (#1464)", Test_PlayHealth);
	Tests_Run("Legends_PoolPoints and Legends_PoolHit (#1464)", Test_PoolHit);
	Tests_Run("Legends_X1000Value (#1464)", Test_X1000Value);
	Tests_Run("Legends_ScaledInterval", Test_ScaledInterval);
	Tests_Run("Legends_RescaleHealth", Test_RescaleHealth);
	Tests_Run("Titan_MissionTier", Test_MissionTier);
	Tests_Run("Legends_ModeKind and Legends_ModeDifficulty", Test_ModeNames);
	Tests_Run("Legends_RobotSide and Legends_OtherTeam", Test_RobotSide);
	Tests_Run("Legends_NeutralBlocks", Test_NeutralBlocks);
	Tests_Run("Legends_NeutralSide", Test_NeutralSide);
	Tests_Run("Legends_NeutralStartTeam and Legends_NormalDue", Test_NormalCadence);
	Tests_Run("Legends_BotClassName", Test_BotClassName);
	Tests_Run("MvM unchanged by the neutral legend", Test_MvmUnchanged);
	Tests_Run("Legends_DetailParts and keys (#1118)", Test_DetailParts);
	Tests_Run("Legends_StoryMap and Legends_StoryAllows (#1155)", Test_StoryMap);
	Tests_Run("Legends_DamageSummary and Legends_LifeEnd (#1155)", Test_DamageSummary);
	Tests_End();
}

void Test_ClassFromKey()
{
	AssertEq("scout", Legends_ClassFromKey("scout"), 1);
	AssertEq("soldier", Legends_ClassFromKey("soldier"), 3);
	AssertEq("demoman", Legends_ClassFromKey("demoman"), 4);
	AssertEq("engineer", Legends_ClassFromKey("engineer"), 9);
	AssertEq("case-insensitive", Legends_ClassFromKey("Spy"), 8);
	AssertEq("empty (class not known yet)", Legends_ClassFromKey(""), 0);
	AssertEq("unknown", Legends_ClassFromKey("civilian"), 0);
}

void Test_PowerFromKey()
{
	AssertEq("none", Legends_PowerFromKey("none"), LegendPower_None);
	AssertEq("sentryNest", Legends_PowerFromKey("sentryNest"), LegendPower_SentryNest);
	AssertEq("rocketJump", Legends_PowerFromKey("rocketJump"), LegendPower_RocketJump);
	AssertEq("larper", Legends_PowerFromKey("larper"), LegendPower_Larper);
	AssertEq("barrage is the old key of larper", Legends_PowerFromKey("barrage"), LegendPower_Larper);
	AssertEq("arrowVolley", Legends_PowerFromKey("arrowVolley"), LegendPower_ArrowVolley);
	AssertEq("revengeCrits", Legends_PowerFromKey("revengeCrits"), LegendPower_RevengeCrits);
	AssertEq("cloak", Legends_PowerFromKey("cloak"), LegendPower_Cloak);
	AssertEq("kritzkrieg", Legends_PowerFromKey("kritzkrieg"), LegendPower_Kritzkrieg);
	AssertEq("brawl", Legends_PowerFromKey("brawl"), LegendPower_Brawl);
	AssertEq("mimic", Legends_PowerFromKey("mimic"), LegendPower_Mimic);
	AssertEq("unknown is none", Legends_PowerFromKey("laser"), LegendPower_None);
}

void Test_MimicPower()
{
	AssertEq("roll 0 is the first", Legends_MimicPower(0.0), LegendPower_SentryNest);
	AssertEq("roll near 1 is the last", Legends_MimicPower(0.9999), LegendPower_Larper);
	AssertEq("roll 1 stays in range", Legends_MimicPower(1.0), LegendPower_Larper);
	AssertEq("negative stays in range", Legends_MimicPower(-0.5), LegendPower_SentryNest);
	for (int i = 0; i < 100; i++)
	{
		int power = Legends_MimicPower(float(i) / 100.0);
		AssertTrue("never borrows mimic", power != LegendPower_Mimic);
		AssertTrue("never borrows none", power != LegendPower_None);
	}
	AssertEq("may borrow The Larper", Legends_MimicPower(0.95), LegendPower_Larper);
	char name[32];
	Legends_PowerName(LegendPower_Kritzkrieg, name, sizeof(name));
	AssertStrEq("power name", name, "Kritzkrieg");
	Legends_PowerName(99, name, sizeof(name));
	AssertStrEq("unknown power has no name", name, "");
}

void Test_RobotModel()
{
	char model[PLATFORM_MAX_PATH];
	AssertTrue("soldier has a model", Legends_RobotModel(3, model, sizeof(model)));
	AssertStrEq("giant soldier", model, "models/bots/soldier_boss/bot_soldier_boss.mdl");
	AssertTrue("spy has a model", Legends_RobotModel(8, model, sizeof(model)));
	AssertStrEq("spy robot", model, "models/bots/spy/bot_spy.mdl");
	AssertFalse("unknown class", Legends_RobotModel(0, model, sizeof(model)));
	AssertStrEq("unknown class clears", model, "");
	AssertFalse("out of range", Legends_RobotModel(10, model, sizeof(model)));
}

void Test_ClassBaseHealth()
{
	AssertEq("heavy", Legends_ClassBaseHealth(6), 300);
	AssertEq("soldier", Legends_ClassBaseHealth(3), 200);
	AssertEq("medic", Legends_ClassBaseHealth(5), 150);
	AssertEq("engineer", Legends_ClassBaseHealth(9), 125);
	AssertEq("unknown", Legends_ClassBaseHealth(0), 0);
}

void Test_WeaponSlot()
{
	AssertEq("primary", Legends_WeaponSlot(3, 0), 0);
	AssertEq("secondary", Legends_WeaponSlot(3, 1), 1);
	AssertEq("melee", Legends_WeaponSlot(3, 2), 2);
	AssertEq("spy revolver", Legends_WeaponSlot(8, 1), 0);
	AssertEq("spy sapper", Legends_WeaponSlot(8, 4), 1);
	AssertEq("spy knife", Legends_WeaponSlot(8, 2), 2);
	AssertEq("spy watch", Legends_WeaponSlot(8, 6), 4);
	AssertEq("engineer pda", Legends_WeaponSlot(9, 5), 3);
	AssertEq("engineer builder is not handed out", Legends_WeaponSlot(9, 4), -1);
	AssertEq("cosmetic", Legends_WeaponSlot(3, 7), -1);
	AssertEq("not for the class", Legends_WeaponSlot(3, -1), -1);
}

void Test_IsObjectId()
{
	AssertTrue("24 hex", Legends_IsObjectId("65f1c0ffee0000000000abcd"));
	AssertTrue("upper case", Legends_IsObjectId("65F1C0FFEE0000000000ABCD"));
	AssertFalse("too short", Legends_IsObjectId("65f1c0ffee"));
	AssertFalse("not hex", Legends_IsObjectId("65f1c0ffee0000000000abcz"));
	AssertFalse("empty", Legends_IsObjectId(""));
}

void Test_PickIndex()
{
	int slots[4] = { 3, 1, 5, 2 };
	bool all[4] = { true, true, true, true };
	// No last legend: the roll picks among all four, in list order.
	AssertEq("roll 0: first", Legends_PickIndex(slots, all, 4, -1, 0), 0);
	AssertEq("roll 3: fourth", Legends_PickIndex(slots, all, 4, -1, 3), 3);
	AssertEq("roll wraps", Legends_PickIndex(slots, all, 4, -1, 5), 1);
	AssertTrue("negative roll is fine", Legends_PickIndex(slots, all, 4, -1, -7) >= 0);
	// Never the same legend twice in a row while another can fight.
	AssertEq("after slot 3, roll 0: skips it", Legends_PickIndex(slots, all, 4, 3, 0), 1);
	AssertEq("after slot 3, roll 2: fourth", Legends_PickIndex(slots, all, 4, 3, 2), 3);
	AssertEq("after slot 3, roll 3: wraps past it", Legends_PickIndex(slots, all, 4, 3, 3), 1);
	bool repeat = false;
	for (int roll = 0; roll < 64; roll++)
	{
		if (Legends_PickIndex(slots, all, 4, 5, roll) == 2)
		{
			repeat = true;
		}
	}
	AssertFalse("slot 5 never twice in a row", repeat);
	// Every legend that can fight comes up.
	bool seen[4];
	for (int roll = 0; roll < 64; roll++)
	{
		seen[Legends_PickIndex(slots, all, 4, -1, roll)] = true;
	}
	AssertTrue("all four come up", seen[0] && seen[1] && seen[2] && seen[3]);
	bool some[4] = { true, false, false, false };
	AssertEq("only one can fight", Legends_PickIndex(slots, some, 4, 1, 9), 0);
	AssertEq("only the last one can fight: it comes back", Legends_PickIndex(slots, some, 4, 3, 9), 0);
	bool none[4];
	AssertEq("none can fight", Legends_PickIndex(slots, none, 4, -1, 0), -1);
	AssertEq("empty list", Legends_PickIndex(slots, all, 0, -1, 0), -1);
}

void Test_CapAndCredit()
{
	AssertTrue("small hit kept", Legends_CapHit(42.0) == 42.0);
	AssertTrue("big hit capped", Legends_CapHit(1200.0) == LEGENDS_HIT_CAP);
	AssertTrue("negative is 0", Legends_CapHit(-5.0) == 0.0);
	AssertEq("credit rounds", Legends_Credit(42.6, 1000), 43);
	AssertEq("credit at most the health left", Legends_Credit(150.0, 90), 90);
	AssertEq("dead robot scores nothing", Legends_Credit(150.0, 0), 0);
	AssertEq("hit held to the cap", Legends_HitFloor(110000, 150), 109850);
	AssertEq("fatal hit not held", Legends_HitFloor(120, 120), -1);
	AssertEq("no hit seen", Legends_HitFloor(-1, 150), -1);
	AssertEq("no limit set", Legends_HitFloor(5000, -1), -1);
	AssertEq("zeroed hit keeps all", Legends_HitFloor(900, 0), 900);
}

void Test_RobotHealth()
{
	AssertEq("robot health", Legends_RobotHealth(40000, 5000000), 40000);
	AssertEq("last points of the pool", Legends_RobotHealth(40000, 1234), 1234);
	AssertEq("at least 1", Legends_RobotHealth(40000, 0), 1);
	AssertEq("at most the API bound", Legends_RobotHealth(20000000, 50000000), LEGENDS_ROBOT_MAX);
}

void Test_Remaining()
{
	AssertEq("player kill", Legends_Remaining(0, 120, 40000), 0);
	AssertEq("kill trigger", Legends_Remaining(31000, 31000, 40000), 31000);
	AssertEq("slay: last known health", Legends_Remaining(-1, 25000, 40000), 25000);
	AssertEq("never above the robot", Legends_Remaining(-1, 50000, 40000), 40000);
	AssertEq("never negative", Legends_Remaining(-1, -20, 40000), 0);
}

void Test_IsPlayCode()
{
	AssertTrue("kill", Legends_IsPlayCode("kill"));
	AssertTrue("capture_point", Legends_IsPlayCode("capture_point"));
	AssertTrue("destroy_tank", Legends_IsPlayCode("destroy_tank"));
	AssertTrue("heal", Legends_IsPlayCode("heal"));
	AssertTrue("weak point ignite", Legends_IsPlayCode("ignite"));
	AssertFalse("boss_damage is legend:<id>", Legends_IsPlayCode("boss_damage"));
	AssertFalse("unknown", Legends_IsPlayCode("taunt_kill"));
	AssertFalse("empty", Legends_IsPlayCode(""));
}

void Test_RespawnDue()
{
	// One-wave mission: the next legend once the last one has been gone the interval.
	AssertTrue("1/1, gone 300 s of 300", Legends_RespawnDue(1, 300.0, 300.0));
	AssertTrue("1/1, gone longer", Legends_RespawnDue(1, 300.0, 1000.0));
	AssertFalse("1/1, gone 299 s of 300", Legends_RespawnDue(1, 300.0, 299.0));
	AssertTrue("1/1, a shorter interval set live", Legends_RespawnDue(1, 60.0, 61.0));
	// Several waves keep one legend per wave; 0 turns it off; not MvM (0 waves) never.
	AssertFalse("7 waves", Legends_RespawnDue(7, 300.0, 1000.0));
	AssertFalse("2 waves", Legends_RespawnDue(2, 300.0, 1000.0));
	AssertFalse("interval 0: off", Legends_RespawnDue(1, 0.0, 1000.0));
	AssertFalse("not MvM", Legends_RespawnDue(0, 300.0, 1000.0));
}

void Test_ScaledRobotHealth()
{
	// perHuman 0.5: (2 + humans) / 2 of the roster's robot health.
	AssertEq("no humans: the roster's health", Legends_ScaledRobotHealth(20000, 0, 0.5, 32, 1.0), 20000);
	AssertEq("one human: 1.5x", Legends_ScaledRobotHealth(20000, 1, 0.5, 32, 1.0), 30000);
	AssertEq("ten humans: 6x", Legends_ScaledRobotHealth(20000, 10, 0.5, 32, 1.0), 120000);
	AssertEq("expert 1.5x on top", Legends_ScaledRobotHealth(20000, 10, 0.5, 32, 1.5), 180000);
	AssertEq("humans past the cap do not count", Legends_ScaledRobotHealth(10000, 40, 0.5, 4, 1.0), 30000);
	AssertEq("at most the API bound", Legends_ScaledRobotHealth(900000, 32, 0.5, 32, 2.0), LEGENDS_ROBOT_MAX);
	AssertEq("per human 0: the roster's health", Legends_ScaledRobotHealth(20000, 24, 0.0, 32, 1.0), 20000);
	AssertEq("at least 1", Legends_ScaledRobotHealth(20000, 5, 0.5, 32, 0.0), 1);
	AssertEq("negative humans are none", Legends_ScaledRobotHealth(20000, -3, 0.5, 32, 1.0), 20000);
	// The pool still caps it afterwards, and the credit per hit is unchanged.
	AssertEq("then capped by the pool", Legends_RobotHealth(Legends_ScaledRobotHealth(20000, 10, 0.5, 32, 1.0), 50000), 50000);
	AssertEq("credit per hit unchanged", Legends_Credit(150.0, Legends_ScaledRobotHealth(20000, 10, 0.5, 32, 1.0)), 150);
}

void Test_PlayHealth()
{
	AssertTrue("one human: the base", Legends_X1000Factor(1, 5.0, 1.0, 32) == 5.0);
	AssertTrue("no humans: the base", Legends_X1000Factor(0, 5.0, 1.0, 32) == 5.0);
	AssertTrue("six humans: 5 + 5", Legends_X1000Factor(6, 5.0, 1.0, 32) == 10.0);
	AssertTrue("humans past the cap do not count", Legends_X1000Factor(40, 5.0, 1.0, 10) == 14.0);
	AssertTrue("never under 1", Legends_X1000Factor(3, 0.0, 0.0, 32) == 1.0);
	AssertEq("without x1000 the pool points", Legends_PlayHealth(120000, 1.0), 120000);
	AssertEq("one human, intermediate", Legends_PlayHealth(34500, 5.0), 172500);
	AssertEq("six humans, intermediate: past 200,000", Legends_PlayHealth(92000, 10.0), 920000);
	AssertEq("ten humans, 666", Legends_PlayHealth(240000, 14.0), 3360000);
	AssertEq("at most the API bound", Legends_PlayHealth(900000, 14.0), LEGENDS_ROBOT_MAX);
	AssertEq("at least 1", Legends_PlayHealth(0, 5.0), 1);
}

void Test_PoolHit()
{
	AssertEq("whole robot, whole points", Legends_PoolPoints(920000, 920000, 92000), 92000);
	AssertEq("half", Legends_PoolPoints(460000, 920000, 92000), 46000);
	AssertEq("dead", Legends_PoolPoints(0, 920000, 92000), 0);
	AssertEq("below 0", Legends_PoolPoints(-50, 920000, 92000), 0);
	AssertEq("without x1000 the hit itself", Legends_PoolHit(20000, 120, 20000, 20000), 120);
	AssertEq("x10: a tenth", Legends_PoolHit(920000, 1000, 920000, 92000), 100);
	AssertEq("still at most the cap", Legends_PoolHit(920000, 500000, 920000, 92000), 150);
	AssertEq("no damage", Legends_PoolHit(920000, 0, 920000, 92000), 0);
	// Hits smaller than one point add up to all of the points.
	int health = 1000, points = 0;
	while (health > 0)
	{
		points += Legends_PoolHit(health, 3, 1000, 100);
		health -= 3;
	}
	AssertEq("small hits add up without a loss", points, 100);
}

void Test_X1000Value()
{
	AssertTrue("Powerjack, bullets", Legends_X1000Value("dmg taken from bullets increased", 1001.0) == 1.0);
	AssertTrue("Powerjack, melee", Legends_X1000Value("dmg from melee increased", 401.0) == 1.0);
	AssertTrue("all damage", Legends_X1000Value("dmg taken increased", 101.0) == 1.0);
	AssertTrue("less damage taken stays", Legends_X1000Value("dmg taken from fire increased", 0.5) == 0.5);
	AssertTrue("a resistance stays", Legends_X1000Value("dmg taken from fire reduced", 0.1) == 0.1);
	AssertTrue("a damage bonus stays", Legends_X1000Value("damage bonus HIDDEN", 40.0) == 40.0);
	AssertTrue("heal on kill stays", Legends_X1000Value("heal on kill", 15000.0) == 15000.0);
}

void Test_ScaledInterval()
{
	AssertTrue("one human: the base", Legends_ScaledInterval(300.0, 1, 0.1, 32, 120.0) == 300.0);
	AssertTrue("no humans: the base", Legends_ScaledInterval(300.0, 0, 0.1, 32, 120.0) == 300.0);
	AssertTrue("six humans: 300 / 1.5", FloatAbs(Legends_ScaledInterval(300.0, 6, 0.1, 32, 120.0) - 200.0) < 0.01);
	AssertTrue("24 humans: the floor", Legends_ScaledInterval(300.0, 24, 0.1, 32, 120.0) == 120.0);
	AssertTrue("a base under the floor stays", Legends_ScaledInterval(60.0, 24, 0.1, 32, 120.0) == 60.0);
	AssertTrue("0 is off and stays off", Legends_ScaledInterval(0.0, 24, 0.1, 32, 120.0) == 0.0);
	AssertTrue("normal cadence, 11 humans: 900 / 2", FloatAbs(Legends_ScaledInterval(900.0, 11, 0.1, 32, 120.0) - 450.0) < 0.01);
	AssertTrue("humans past the cap do not count", FloatAbs(Legends_ScaledInterval(900.0, 30, 0.1, 11, 120.0) - 450.0) < 0.01);
}

void Test_RescaleHealth()
{
	AssertEq("same fraction", Legends_RescaleHealth(5000, 10000, 20000), 10000);
	AssertEq("a human left", Legends_RescaleHealth(30000, 40000, 20000), 15000);
	AssertEq("never above the new max", Legends_RescaleHealth(50000, 40000, 20000), 20000);
	AssertEq("at least 1", Legends_RescaleHealth(0, 40000, 20000), 1);
	AssertEq("no old max: full", Legends_RescaleHealth(100, 0, 20000), 20000);
}

void Test_MissionTier()
{
	AssertEq("advanced", Titan_MissionTier("mvm_coaltown_advanced", "mvm_coaltown"), LegendMode_Advanced);
	AssertEq("advanced1", Titan_MissionTier("mvm_bigrock_advanced1", "mvm_bigrock"), LegendMode_Advanced);
	AssertEq("intermediate", Titan_MissionTier("mvm_decoy_intermediate", "mvm_decoy"), LegendMode_Intermediate);
	AssertEq("expert", Titan_MissionTier("mvm_mannworks_expert1", "mvm_mannworks"), LegendMode_Expert);
	AssertEq("a community title", Titan_MissionTier("Int Anomalous Materials", "mvm_anomalous"), LegendMode_Intermediate);
	AssertEq("no difficulty: normal", Titan_MissionTier("mvm_decoy", "mvm_decoy"), LegendMode_Normal);
	AssertEq("wave 666", Titan_MissionTier("mvm_ghost_town_666", "mvm_ghost_town"), LegendMode_666);
	AssertEq("another map's mission", Titan_MissionTier("mvm_rottenburg_adv_tank", "mvm_bigrock"), LegendMode_Advanced);
	AssertEq("empty: normal", Titan_MissionTier("", "mvm_decoy"), LegendMode_Normal);
}

void Test_ModeNames()
{
	char text[16];
	Legends_ModeKind(LegendMode_Expert, text, sizeof(text));
	AssertStrEq("expert is mvm", text, "mvm");
	Legends_ModeDifficulty(LegendMode_Expert, text, sizeof(text));
	AssertStrEq("expert", text, "expert");
	Legends_ModeKind(LegendMode_Aot, text, sizeof(text));
	AssertStrEq("aot", text, "aot");
	Legends_ModeDifficulty(LegendMode_Aot, text, sizeof(text));
	AssertStrEq("aot has no difficulty", text, "none");
	Legends_ModeKind(LegendMode_Pub, text, sizeof(text));
	AssertStrEq("normal server", text, "normal");
	Legends_ModeKind(99, text, sizeof(text));
	AssertStrEq("unknown is a normal server", text, "normal");
	Legends_ModeDifficulty(LegendMode_666, text, sizeof(text));
	AssertStrEq("666", text, "666");
}

void Test_RobotSide()
{
	AssertEq("humans on RED: robots BLU", Legends_RobotSide(6, 0), 3);
	AssertEq("humans on BLU: robots RED", Legends_RobotSide(0, 6), 2);
	AssertEq("humans on both: BLU", Legends_RobotSide(3, 3), 3);
	AssertEq("no humans: BLU", Legends_RobotSide(0, 0), 3);
	AssertEq("other of RED", Legends_OtherTeam(2), 3);
	AssertEq("other of BLU", Legends_OtherTeam(3), 2);
}

void Test_NeutralBlocks()
{
	AssertTrue("teammates stay blocked", Legends_NeutralBlocks(2, 2, false, false));
	AssertTrue("BLU teammates too", Legends_NeutralBlocks(3, 3, false, false));
	AssertFalse("a hit on or by the legend lands", Legends_NeutralBlocks(2, 2, true, false));
	AssertFalse("own rockets (self damage)", Legends_NeutralBlocks(3, 3, false, true));
	AssertFalse("enemies as always", Legends_NeutralBlocks(2, 3, false, false));
	AssertFalse("spectators and the world", Legends_NeutralBlocks(1, 1, false, false));
}

void Test_NeutralSide()
{
	AssertEq("turns on the nearest RED", Legends_NeutralSide(2, 2, 10.0, 4.0, 20.0), 3);
	AssertEq("already against BLU", Legends_NeutralSide(2, 3, 10.0, 4.0, 20.0), 2);
	AssertEq("not sooner than the gap", Legends_NeutralSide(2, 2, 3.0, 4.0, 20.0), 2);
	AssertEq("sees nobody: stays", Legends_NeutralSide(3, 0, 10.0, 4.0, 20.0), 3);
	AssertEq("sees nobody for long: changes", Legends_NeutralSide(3, 0, 20.0, 4.0, 20.0), 2);
}

void Test_NormalCadence()
{
	AssertEq("fewer on BLU: BLU", Legends_NeutralStartTeam(5, 4), 3);
	AssertEq("fewer on RED: RED", Legends_NeutralStartTeam(4, 5), 2);
	AssertEq("a tie: RED", Legends_NeutralStartTeam(5, 5), 2);
	AssertTrue("due", Legends_NormalDue(900.0, 900.0, 6, 6, false));
	AssertFalse("too soon", Legends_NormalDue(899.0, 900.0, 6, 6, false));
	AssertFalse("too few humans", Legends_NormalDue(5000.0, 900.0, 5, 6, false));
	AssertFalse("one at a time", Legends_NormalDue(5000.0, 900.0, 12, 6, true));
	AssertFalse("interval 0: off", Legends_NormalDue(5000.0, 0.0, 12, 6, false));
}

void Test_BotClassName()
{
	char text[16];
	Legends_BotClassName(6, text, sizeof(text));
	AssertStrEq("heavy", text, "heavyweapons");
	Legends_BotClassName(3, text, sizeof(text));
	AssertStrEq("soldier", text, "soldier");
	Legends_BotClassName(0, text, sizeof(text));
	AssertStrEq("unknown", text, "");
}

void Test_DetailParts()
{
	char text[48];
	Legends_DetailParts(3, 18, 2, text, sizeof(text));
	AssertStrEq("soldier, rocket launcher, red", text, "soldier:18:red");
	Legends_DetailParts(1, 13, 3, text, sizeof(text));
	AssertStrEq("scout, scattergun, blu", text, "scout:13:blu");
	Legends_DetailParts(9, 0, 3, text, sizeof(text));
	AssertStrEq("defindex 0 is an item (the Bat)", text, "engineer:0:blu");
	Legends_DetailParts(0, -1, 1, text, sizeof(text));
	AssertStrEq("nothing known", text, "x:x:x");
	Legends_DetailParts(6, 1000000, 0, text, sizeof(text));
	AssertStrEq("defindex past the max, no team", text, "heavy:x:x");
	Legends_DetailParts(10, 15, 2, text, sizeof(text));
	AssertStrEq("class past the table", text, "x:15:red");
	Legends_ClassKey(8, text, sizeof(text));
	AssertStrEq("spy key", text, "spy");
	Legends_TeamKey(3, text, sizeof(text));
	AssertStrEq("blu key", text, "blu");
	Legends_TeamKey(1, text, sizeof(text));
	AssertStrEq("spectator has no key", text, "");
	AssertTrue("kill names a weapon", Legends_CodeHasWeapon("kill"));
	AssertTrue("heal names a weapon", Legends_CodeHasWeapon("heal"));
	AssertFalse("capture_point names none", Legends_CodeHasWeapon("capture_point"));
	AssertFalse("revive_player names none", Legends_CodeHasWeapon("revive_player"));
}

void Test_MvmUnchanged()
{
	// MvM: the robots stay BLU against RED humans, the one-wave cadence keeps its rule,
	// and teammates of a robot server are never touched (no neutral legend there).
	AssertEq("robots BLU", Legends_RobotSide(4, 0), 3);
	AssertTrue("one-wave respawn as before", Legends_RespawnDue(1, 300.0, 300.0));
	AssertFalse("seven waves: one per wave", Legends_RespawnDue(7, 300.0, 1000.0));
	AssertEq("one human alone: the interval is the base", RoundToFloor(Legends_ScaledInterval(300.0, 1, 0.1, 32, 120.0)), 300);
}

void Test_StoryMap()
{
	AssertTrue("ep14 is a story map", Legends_StoryMap("mvm_ma_ep14_3_v6", LEGENDS_STORY_MAPS));
	AssertTrue("ep10 is a story map", Legends_StoryMap("mvm_ma_ep10_3_v4", LEGENDS_STORY_MAPS));
	AssertTrue("any case", Legends_StoryMap("MVM_MA_EP1_3_V4", LEGENDS_STORY_MAPS));
	AssertTrue("the long legacy prefix", Legends_StoryMap("mvm_machine_attacks_ep2", LEGENDS_STORY_MAPS));
	AssertFalse("a normal MvM map", Legends_StoryMap("mvm_coaltown", LEGENDS_STORY_MAPS));
	AssertFalse("an adventure map", Legends_StoryMap("mvm_adventure_of_30wave_ep1", LEGENDS_STORY_MAPS));
	AssertFalse("ma_ inside the name only", Legends_StoryMap("mvm_mannhattan", LEGENDS_STORY_MAPS));
	AssertFalse("no prefixes", Legends_StoryMap("mvm_ma_ep14_3_v6", ""));
	AssertFalse("story map: no wave, cadence or egg legend", Legends_StoryAllows(true, false));
	AssertTrue("story map: sm_spawnlegend still works", Legends_StoryAllows(true, true));
	AssertTrue("other maps as before", Legends_StoryAllows(false, false));
}

void Test_DamageSummary()
{
	int damage[6] = { 999, 0, 1200, 0, 450, 3000 };
	int hitters, top;
	AssertEq("total, index 0 not a player", Legends_DamageSummary(damage, sizeof(damage), hitters, top), 4650);
	AssertEq("three players scored", hitters, 3);
	AssertEq("the most one player scored", top, 3000);
	int none[4];
	AssertEq("nobody scored", Legends_DamageSummary(none, sizeof(none), hitters, top), 0);
	AssertEq("no hitters", hitters, 0);
	AssertEq("no top", top, 0);
	char end[16];
	Legends_LifeEnd(false, false, end, sizeof(end));
	AssertStrEq("dead: killed", end, "killed");
	Legends_LifeEnd(false, true, end, sizeof(end));
	AssertStrEq("alive: removed", end, "removed");
	Legends_LifeEnd(true, true, end, sizeof(end));
	AssertStrEq("bot leaving", end, "disconnected");
}
