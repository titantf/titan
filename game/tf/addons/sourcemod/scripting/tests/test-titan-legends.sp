// Tests of titan-legends' pure fight logic (titan-legends/pure.sp): API class
// and power keys, robot models, weapon slots, legend ids, the legend a server
// spawns, the per-hit cap and the health a kill reports. Run by
// `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-legends/pure.sp"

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
	Tests_Run("Legends_IsPlayCode", Test_IsPlayCode);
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
	AssertEq("barrage", Legends_PowerFromKey("barrage"), LegendPower_Barrage);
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
	AssertEq("roll near 1 is the last", Legends_MimicPower(0.9999), LegendPower_Brawl);
	AssertEq("roll 1 stays in range", Legends_MimicPower(1.0), LegendPower_Brawl);
	AssertEq("negative stays in range", Legends_MimicPower(-0.5), LegendPower_SentryNest);
	for (int i = 0; i < 100; i++)
	{
		int power = Legends_MimicPower(float(i) / 100.0);
		AssertTrue("never borrows mimic", power != LegendPower_Mimic);
		AssertTrue("never borrows none", power != LegendPower_None);
		AssertTrue("never borrows barrage (needs rockets)", power != LegendPower_Barrage);
	}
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
	AssertEq("first: lowest slot", Legends_PickIndex(slots, all, 4, -1), 1);
	AssertEq("after slot 1: slot 2", Legends_PickIndex(slots, all, 4, 1), 3);
	AssertEq("after slot 3: slot 5", Legends_PickIndex(slots, all, 4, 3), 2);
	AssertEq("after the last: wraps", Legends_PickIndex(slots, all, 4, 5), 1);
	bool some[4] = { true, false, false, false };
	AssertEq("only one can fight", Legends_PickIndex(slots, some, 4, 3), 0);
	bool none[4];
	AssertEq("none can fight", Legends_PickIndex(slots, none, 4, -1), -1);
	AssertEq("empty list", Legends_PickIndex(slots, all, 0, -1), -1);
}

void Test_CapAndCredit()
{
	AssertTrue("small hit kept", Legends_CapHit(42.0) == 42.0);
	AssertTrue("big hit capped", Legends_CapHit(1200.0) == LEGENDS_HIT_CAP);
	AssertTrue("negative is 0", Legends_CapHit(-5.0) == 0.0);
	AssertEq("credit rounds", Legends_Credit(42.6, 1000), 43);
	AssertEq("credit at most the health left", Legends_Credit(150.0, 90), 90);
	AssertEq("dead robot scores nothing", Legends_Credit(150.0, 0), 0);
}

void Test_RobotHealth()
{
	AssertEq("robot health", Legends_RobotHealth(40000, 5000000), 40000);
	AssertEq("last points of the pool", Legends_RobotHealth(40000, 1234), 1234);
	AssertEq("at least 1", Legends_RobotHealth(40000, 0), 1);
	AssertEq("at most the API bound", Legends_RobotHealth(900000, 5000000), LEGENDS_ROBOT_MAX);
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
