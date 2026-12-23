// Tests of the legend signature weapon's pure logic (titan-legends/weapon-pure.sp):
// which weapons drop, the stats of a test one, who may pick it up. Run by
// `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-legends/weapon-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-legends weapon",
	author = "Titan",
	description = "SourceMod tests of titan-legends/weapon-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-legends-weapon");
	Tests_Run("LegendWeapon_IsHoldable", Test_IsHoldable);
	Tests_Run("LegendWeapon_Stats", Test_Stats);
	Tests_Run("LegendWeapon_CanPick", Test_CanPick);
	Tests_Run("LegendWeapon_Move", Test_Move);
	Tests_Run("LegendWeapon_ClassName", Test_ClassName);
	Tests_End();
}

void Test_IsHoldable()
{
	AssertTrue("rocket launcher", LegendWeapon_IsHoldable("tf_weapon_rocketlauncher"));
	AssertTrue("compound bow", LegendWeapon_IsHoldable("tf_weapon_compound_bow"));
	AssertTrue("medigun", LegendWeapon_IsHoldable("tf_weapon_medigun"));
	AssertTrue("all-class melee", LegendWeapon_IsHoldable("saxxy"));
	AssertFalse("shield", LegendWeapon_IsHoldable("tf_wearable_demoshield"));
	AssertFalse("boots", LegendWeapon_IsHoldable("tf_wearable"));
	AssertFalse("builder", LegendWeapon_IsHoldable("tf_weapon_builder"));
	AssertFalse("sapper", LegendWeapon_IsHoldable("tf_weapon_sapper"));
	AssertFalse("construction pda", LegendWeapon_IsHoldable("tf_weapon_pda_engineer_build"));
	AssertFalse("disguise kit", LegendWeapon_IsHoldable("tf_weapon_pda_spy"));
	AssertFalse("watch", LegendWeapon_IsHoldable("tf_weapon_invis"));
	AssertFalse("empty", LegendWeapon_IsHoldable(""));
}

static float Test_StatOf(const int[] attrs, const float[] values, int count, int attr)
{
	for (int i = 0; i < count; i++)
	{
		if (attrs[i] == attr)
		{
			return values[i];
		}
	}
	return -1.0;
}

void Test_Stats()
{
	int attrs[TITAN_FOUND_ATTRS_MAX];
	float values[TITAN_FOUND_ATTRS_MAX];
	int count = LegendWeapon_Stats(false, false, attrs, values, sizeof(attrs));
	AssertEq("weapon stats", count, 4);
	AssertTrue("+50% damage", Test_StatOf(attrs, values, count, 2) == 1.5);
	AssertTrue("faster fire", Test_StatOf(attrs, values, count, 6) == 0.8);
	AssertTrue("bigger clip", Test_StatOf(attrs, values, count, 4) == 1.5);
	AssertTrue("faster reload", Test_StatOf(attrs, values, count, 97) == 0.7);
	AssertTrue("no heal stat on a launcher", Test_StatOf(attrs, values, count, 8) == -1.0);

	count = LegendWeapon_Stats(true, false, attrs, values, sizeof(attrs));
	AssertTrue("the volley legend's bow fires twice as fast", Test_StatOf(attrs, values, count, 6) == 0.5);

	count = LegendWeapon_Stats(false, true, attrs, values, sizeof(attrs));
	AssertEq("medigun stats", count, 6);
	AssertTrue("heal rate", Test_StatOf(attrs, values, count, 8) == 1.5);
	AssertTrue("charge rate", Test_StatOf(attrs, values, count, 10) == 1.5);

	AssertEq("never past the buffer", LegendWeapon_Stats(false, true, attrs, values, 3), 3);
}

void Test_CanPick()
{
	AssertTrue("soldier on soldier weapon", LegendWeapon_CanPick(3, 3, true, false));
	AssertFalse("other class", LegendWeapon_CanPick(1, 3, true, false));
	AssertFalse("dead", LegendWeapon_CanPick(3, 3, false, false));
	AssertFalse("bot", LegendWeapon_CanPick(3, 3, true, true));
	AssertFalse("no class", LegendWeapon_CanPick(0, 0, true, false));
}

/** Drop and pickup (#1468): the same weapon, and only ever one of it. */
void Test_Move()
{
	LegendWeaponItem hands, ground, other;
	hands.defindex = 205;
	hands.classType = 3;
	hands.power = 4;
	hands.scale = 2.0;
	hands.attrCount = 1;
	hands.attrs[0] = 2;
	hands.values[0] = 2.0;
	hands.keptBy = 4242;
	strcopy(hands.title, sizeof(LegendWeaponItem::title), "The Larper");

	AssertTrue("dropped", LegendWeapon_Move(hands, ground));
	AssertEq("not in the hands", hands.defindex, 0);
	AssertFalse("nothing left to drop again", LegendWeapon_Move(hands, other));
	AssertTrue("another player takes it", LegendWeapon_Move(ground, other));
	AssertEq("not on the ground", ground.defindex, 0);
	AssertEq("weapon", other.defindex, 205);
	AssertEq("class", other.classType, 3);
	AssertEq("power", other.power, 4);
	AssertTrue("size", other.scale == 2.0);
	AssertEq("stat count", other.attrCount, 1);
	AssertEq("stat", other.attrs[0], 2);
	AssertTrue("the very value", other.values[0] == 2.0);
	AssertEq("still in the inventory of who took it first: never saved twice", other.keptBy, 4242);
	AssertStrEq("title", other.title, "The Larper");
	ground.defindex = 18;
	AssertFalse("never onto one that is there", LegendWeapon_Move(other, ground));
	AssertEq("the one there is untouched", ground.defindex, 18);
}

void Test_ClassName()
{
	char name[16];
	LegendWeapon_ClassName(3, name, sizeof(name));
	AssertStrEq("soldier", name, "Soldier");
	LegendWeapon_ClassName(4, name, sizeof(name));
	AssertStrEq("demoman", name, "Demoman");
	LegendWeapon_ClassName(9, name, sizeof(name));
	AssertStrEq("engineer", name, "Engineer");
	LegendWeapon_ClassName(0, name, sizeof(name));
	AssertStrEq("none", name, "");
	LegendWeapon_ClassName(12, name, sizeof(name));
	AssertStrEq("out of range", name, "");
}
