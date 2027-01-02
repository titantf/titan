// Tests of the robot weapon drop rules (titan-robotweapons/pure.sp): which
// robots drop, durability, the name with the wear and pickup. And of the rules shared with
// titan-legends (titan/found-weapon-rules): reach, one weapon per slot (#1682),
// slots, stats, tiers and names. What charged robots drop (kind-rules.sp, #1830) is in
// robotweapons-kinds.sp, the wear of weapons in the inventory (copy-rules.sp, #1599)
// in robotweapons-copies.sp, and of lending one out (#7016) in robotweapons-lend.sp.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-robotweapons/pure.sp"
#include "../titan-robotweapons/copy-rules.sp"
#include "../titan-robotweapons/pvp-rules.sp"
#include "../titan-robotweapons/own-rules.sp"
#include "../titan-robotweapons/kind-rules.sp"
#include "../titan-robotweapons/finds-pure.sp"
#include "robotweapons-copies.sp"
#include "robotweapons-finds.sp"
#include "robotweapons-found.sp"
#include "robotweapons-kinds.sp"
#include "robotweapons-lend.sp"
#include "robotweapons-place.sp"
#include "robotweapons-pvp.sp"
#include "robotweapons-own.sp"
#include <titan/letgo-rules>

public Plugin myinfo =
{
	name = "Titan tests: titan-robotweapons",
	author = "Titan",
	description = "SourceMod tests of titan-robotweapons/pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-robotweapons");
	Tests_Run("RobotWeapon_SourceOf", Test_SourceOf);
	Tests_Run("RobotWeapon_Chance", Test_Chance);
	Tests_Run("RobotWeapon_ScaleOf", Test_ScaleOf);
	Tests_Run("RobotWeapon_Durability", Test_Durability);
	Tests_Run("RobotWeapon_Label", Test_Label);
	Tests_Run("a weapon lasts twice as long", Test_Lasts);
	Tests_Run("RobotWeapon_WarningCrossed", Test_Warning);
	Tests_Run("RobotWeapon_IsHoldable", Test_IsHoldable);
	Tests_Run("RobotWeapon_CanPick", Test_CanPick);
	Tests_Run("players on BLU", Test_HumansOnBlu);
	Tests_Run("who sees a drop", Test_WhoSees);
	Tests_Run("RobotWeapon_Move", Test_Move);
	Tests_Run("TitanAmmo_AtMost", Test_AmmoAtMost);
	Tests_Run("RobotWeapon_SourceName", Test_SourceName);
	Tests_Run("RobotWeapon_SourceOfName", Test_SourceOfName);
	Tests_Run("RobotWeapon_IsX1000", Test_IsX1000);
	Tests_Run("RobotCopy_Wear", Test_CopyWear);
	Tests_Run("RobotCopy_IsBorrowed", Test_LendWhose);
	Tests_Run("a lent weapon: only ever one", Test_LendOne);
	Tests_Run("a lent Legend's weapon", Test_LendLegend);
	Tests_Run("a lent weapon wears once", Test_LendWear);
	Tests_Run("lent out after a trade", Test_LendAfterTrade);
	Tests_Run("RobotCopy_IsLeaseDue", Test_LendLease);
	Tests_Run("RobotCopy_Merge", Test_CopyMerge);
	Tests_Run("a copy repaired on titan.tf", Test_CopyRepair);
	Tests_Run("a copy reinforced on titan.tf", Test_CopyReinforced);
	Tests_Run("RobotCopy_Trade", Test_CopyTrade);
	Tests_Run("a Legend's copy never wears", Test_CopyLegend);
	Tests_Run("a found weapon per slot", Test_FoundSlots);
	Tests_Run("one weapon per slot stays in its slot", Test_FoundPlaces);
	Tests_Run("TitanFound_IsPair", Test_FoundPair);
	Tests_Run("TitanFound_Score", Test_Score);
	Tests_Run("TitanFound_WornSlot", Test_WornSlot);
	Tests_Run("TitanFound_IsStat", Test_IsStat);
	Tests_Run("TitanFound_AddLook", Test_AddLook);
	Tests_Run("TitanFound_TierOf", Test_TierOf);
	Tests_Run("TitanFound_TierName", Test_TierName);
	Tests_Run("TitanFound_LimitRobot", Test_LimitRobot);
	Tests_Run("a weapon keeps its tier and robot", Test_MoveRobot);
	Tests_Run("TitanFound_KeptDefindex", Test_KeptDefindex);
	Tests_Run("TitanFound_MissionOf", Test_MissionOf);
	Tests_Run("TitanFound_CleanName", Test_CleanName);
	Tests_Run("TitanFound_Title", Test_Title);
	Tests_Run("where loadout weapons are off", Test_PvpOff);
	Tests_Run("Pvp_Limit", Test_PvpLimits);
	Tests_Run("use my own TF2 weapon", Test_OwnChoice);
	Tests_Run("who fills a slot", Test_OwnFill);
	Tests_Run("a weapon taken off on the site", Test_OwnSite);
	Tests_Run("your own weapon follows the account", Test_OwnAccount);
	Tests_Run("no one-shot the stock weapon has not", Test_PvpOneShot);
	Tests_Run("the kinds are titan-mvm's", Test_KindNames);
	Tests_Run("the drop chance of each kind", Test_KindChances);
	Tests_Run("the tier shares of each kind", Test_KindShares);
	Tests_Run("RobotKind_Owner", Test_KindOwner);
	Tests_Run("RobotKind_Gild", Test_KindGold);
	Tests_Run("which weapon makes room", Test_DropReplace);
	Tests_Finds();
	Tests_End();
}

void Test_SourceOf()
{
	AssertEq("robot", RobotWeapon_SourceOf(true, false, false, "Heavy"), RobotWeaponSource_Robot);
	AssertEq("giant", RobotWeapon_SourceOf(true, true, false, "Giant Heavy"), RobotWeaponSource_Giant);
	AssertEq("human", RobotWeapon_SourceOf(false, false, false, "Player"), RobotWeaponSource_None);
	AssertEq("buster", RobotWeapon_SourceOf(true, false, true, "Sentry Buster"), RobotWeaponSource_None);
	AssertEq("legend", RobotWeapon_SourceOf(true, true, false, "Legend IV · The Larper"), RobotWeaponSource_None);
	AssertEq("legend-like name without the dot", RobotWeapon_SourceOf(true, true, false, "Legendary Soldier"), RobotWeaponSource_Giant);
}

void Test_Chance()
{
	AssertTrue("robot", RobotWeapon_Chance(RobotWeaponSource_Robot, 0.03, 0.25) == 0.03);
	AssertTrue("giant", RobotWeapon_Chance(RobotWeaponSource_Giant, 0.03, 0.25) == 0.25);
	AssertTrue("none", RobotWeapon_Chance(RobotWeaponSource_None, 1.0, 1.0) == 0.0);
	AssertTrue("clamped", RobotWeapon_Chance(RobotWeaponSource_Giant, 0.0, 3.0) == 1.0);
}

void Test_ScaleOf()
{
	AssertTrue("a giant's weapon keeps its size", RobotWeapon_ScaleOf(RobotWeaponSource_Giant, 1.75) == 1.75);
	AssertTrue("a robot's weapon is normal", RobotWeapon_ScaleOf(RobotWeaponSource_Robot, 1.3) == 1.0);
}

void Test_Durability()
{
	AssertTrue("giants last longer", RobotWeapon_MaxDurability(RobotWeaponSource_Giant) > RobotWeapon_MaxDurability(RobotWeaponSource_Robot));
	AssertEq("full", RobotWeapon_Percent(400, 400), 100);
	AssertEq("half", RobotWeapon_Percent(200, 400), 50);
	AssertEq("almost gone shows 1", RobotWeapon_Percent(1, 900), 1);
	AssertEq("gone", RobotWeapon_Percent(0, 400), 0);
	AssertEq("no max", RobotWeapon_Percent(5, 0), 0);
	AssertEq("reinforced", RobotWeapon_Percent(600, 400), 150);
	AssertEq("a little of the extra left", RobotWeapon_Percent(401, 400), 100);
	AssertEq("at most twice full", RobotWeapon_Percent(5000, 400), ROBOTWEAPON_MOST_PERCENT);
}

void Test_Warning()
{
	AssertEq("low", RobotWeapon_WarningCrossed(26, 25), ROBOTWEAPON_WARN_LOW);
	AssertEq("critical", RobotWeapon_WarningCrossed(11, 10), ROBOTWEAPON_WARN_CRITICAL);
	AssertEq("both at once warns critical", RobotWeapon_WarningCrossed(30, 9), ROBOTWEAPON_WARN_CRITICAL);
	AssertEq("no crossing", RobotWeapon_WarningCrossed(24, 23), 0);
	AssertEq("broken is not a warning", RobotWeapon_WarningCrossed(5, 0), 0);
}

void Test_IsHoldable()
{
	AssertTrue("minigun", RobotWeapon_IsHoldable("tf_weapon_minigun"));
	AssertTrue("saxxy", RobotWeapon_IsHoldable("saxxy"));
	AssertFalse("shield", RobotWeapon_IsHoldable("tf_wearable_demoshield"));
	AssertFalse("builder", RobotWeapon_IsHoldable("tf_weapon_builder"));
	AssertFalse("sapper", RobotWeapon_IsHoldable("tf_weapon_sapper"));
	AssertFalse("watch", RobotWeapon_IsHoldable("tf_weapon_invis"));
	AssertFalse("pda", RobotWeapon_IsHoldable("tf_weapon_pda_engineer_build"));
}

void Test_CanPick()
{
	AssertTrue("RED heavy", RobotWeapon_CanPick(6, 6, 2, 2, true, false));
	AssertFalse("other class", RobotWeapon_CanPick(3, 6, 2, 2, true, false));
	AssertFalse("BLU", RobotWeapon_CanPick(6, 6, 3, 2, true, false));
	AssertFalse("dead", RobotWeapon_CanPick(6, 6, 2, 2, false, false));
	AssertFalse("bot", RobotWeapon_CanPick(6, 6, 2, 2, true, true));
}

/** Attack on Teufort can have all players on BLU and the robots on RED (#4887). */
void Test_HumansOnBlu()
{
	AssertTrue("a BLU robot drops", RobotWeapon_IsRobotSide(3, 2));
	AssertFalse("a RED bot is no robot", RobotWeapon_IsRobotSide(2, 2));
	AssertTrue("a RED robot drops when the players are on BLU", RobotWeapon_IsRobotSide(2, 3));
	AssertFalse("a BLU bot is no robot then", RobotWeapon_IsRobotSide(3, 3));
	AssertFalse("spectator", RobotWeapon_IsRobotSide(1, 3));
	AssertTrue("BLU heavy", RobotWeapon_CanPick(6, 6, 3, 3, true, false));
	AssertFalse("RED heavy then", RobotWeapon_CanPick(6, 6, 2, 3, true, false));
}

/** The glow, the marker and the chat line go to who could take the drop from right next to it (#1454). */
void Test_WhoSees()
{
	int classes[] = { 6, 6, 3, 6, 6, 6 };
	int team[] = { 2, 2, 2, 3, 2, 1 };
	bool alive[] = { true, false, true, true, true, false };
	bool bot[] = { false, false, false, false, true, false };
	int sees = 0;
	for (int i = 0; i < sizeof(classes); i++)
	{
		if (RobotWeapon_CanPick(classes[i], 6, team[i], 2, alive[i], bot[i]))
		{
			sees |= 1 << i;
		}
	}
	AssertEq("only the living RED Heavy", sees, 1);
}

static int Test_Copies(const RobotWeaponItem a, const RobotWeaponItem b, const RobotWeaponItem c)
{
	return (a.here ? 1 : 0) + (b.here ? 1 : 0) + (c.here ? 1 : 0);
}

/** Drop and pickup (#1468): the same weapon, as worn as it was, and only ever one of it. */
void Test_Move()
{
	RobotWeaponItem hands, ground, other;
	hands.defindex = 202;
	hands.classType = 6;
	hands.scale = 1.75;
	hands.attrCount = 2;
	hands.attrs[1] = 2;
	hands.values[1] = 1.3;
	hands.durability = 123;
	hands.here = true;
	hands.maxDurability = 900;
	hands.keptBy = 4242;
	hands.copy = 7;
	hands.used = true;
	hands.clip = 3;
	strcopy(hands.title, sizeof(RobotWeaponItem::title), "Giant Heavy's Minigun");

	AssertTrue("dropped", RobotWeapon_Move(hands, ground));
	AssertEq("one after the drop", Test_Copies(hands, ground, other), 1);
	AssertFalse("nothing left to drop again", RobotWeapon_Move(hands, other));
	AssertEq("one after a second try", Test_Copies(hands, ground, other), 1);

	AssertTrue("another player takes it", RobotWeapon_Move(ground, other));
	AssertEq("one after the pickup", Test_Copies(hands, ground, other), 1);
	AssertEq("durability", other.durability, 123);
	AssertEq("full durability", other.maxDurability, 900);
	AssertEq("weapon", other.defindex, 202);
	AssertEq("stat count", other.attrCount, 2);
	AssertEq("stat", other.attrs[1], 2);
	AssertTrue("stat value", other.values[1] == 1.3);
	AssertTrue("size", other.scale == 1.75);
	AssertEq("still in the inventory of who took it first: never saved twice", other.keptBy, 4242);
	AssertEq("its record goes with it", other.copy, 7);
	AssertTrue("used", other.used);
	AssertEq("rounds in the clip", other.clip, 3);
	AssertStrEq("title", other.title, "Giant Heavy's Minigun");

	ground.here = true;
	ground.maxDurability = 400;
	ground.durability = 400;
	AssertFalse("never onto one that is there", RobotWeapon_Move(other, ground));
	AssertEq("both stay", Test_Copies(hands, ground, other), 2);
	AssertEq("the one there is untouched", ground.durability, 400);
}

void Test_AmmoAtMost()
{
	AssertEq("a full clip goes back to what it was", TitanAmmo_AtMost(6, 2), 2);
	AssertEq("never more than the clip holds", TitanAmmo_AtMost(6, 9), 6);
	AssertEq("empty stays empty", TitanAmmo_AtMost(6, 0), 0);
	AssertEq("no clip before: no limit", TitanAmmo_AtMost(6, -1), 6);
	AssertEq("no clip now", TitanAmmo_AtMost(-1, 4), -1);
}

void Test_SourceName()
{
	char name[8];
	RobotWeapon_SourceName(RobotWeaponSource_Robot, name, sizeof(name));
	AssertStrEq("robot", name, "robot");
	RobotWeapon_SourceName(RobotWeaponSource_Giant, name, sizeof(name));
	AssertStrEq("giant", name, "giant");
	AssertTrue("giant and robot sheens differ", RobotWeapon_Sheen(RobotWeaponSource_Giant) != RobotWeapon_Sheen(RobotWeaponSource_Robot));
}

void Test_SourceOfName()
{
	AssertEq("robot", RobotWeapon_SourceOfName("robot"), RobotWeaponSource_Robot);
	AssertEq("giant", RobotWeapon_SourceOfName("giant"), RobotWeaponSource_Giant);
	AssertEq("a Legend's", RobotWeapon_SourceOfName("legend"), RobotWeaponSource_None);
}

static bool Test_X1000Of(RobotWeaponSource source, int attr, float value)
{
	RobotWeaponItem item;
	item.source = source;
	item.attrCount = 2;
	item.attrs[0] = 2025; // the killstreak look counts for nothing
	item.values[0] = 99.0;
	item.attrs[1] = attr;
	item.values[1] = value;
	return RobotWeapon_IsX1000(item);
}

/** The loadout gives a weapon with x1000 stats on x1000 servers only (#1349). */
void Test_IsX1000()
{
	AssertFalse("a giant's damage", Test_X1000Of(RobotWeaponSource_Giant, 2, 3.0));
	AssertFalse("a giant's clip", Test_X1000Of(RobotWeaponSource_Giant, 4, 11.0));
	AssertTrue("x1000 damage", Test_X1000Of(RobotWeaponSource_Giant, 2, 20.0));
	AssertFalse("a Legend's own damage", Test_X1000Of(RobotWeaponSource_None, 2, 2.5));
	AssertTrue("a Legend's x1000 clip", Test_X1000Of(RobotWeaponSource_None, 4, 10.0));
	AssertFalse("a Legend's own firing speed", Test_X1000Of(RobotWeaponSource_None, 6, 0.4));
	AssertTrue("a Legend's x1000 wrench", Test_X1000Of(RobotWeaponSource_None, 6, 0.125));
	AssertTrue("a Legend's x1000 airblast", Test_X1000Of(RobotWeaponSource_None, 256, 0.1));
	AssertTrue("an x1000 Escape Plan", Test_X1000Of(RobotWeaponSource_None, 107, 11.0));
	AssertTrue("a Legend's x1000 health", Test_X1000Of(RobotWeaponSource_None, 26, 5000.0));
}

void Test_Score()
{
	float lookedAt = TitanFound_Score(140.0, 0.95, 130.0);
	float atFeet = TitanFound_Score(70.0, 0.1, 5.0);
	AssertTrue("looked at from a few steps away", lookedAt >= 0.0);
	AssertTrue("at the feet, looking away", atFeet >= 0.0);
	AssertTrue("the one looked at comes first", lookedAt > atFeet);
	AssertTrue("straight at it comes before past it", TitanFound_Score(100.0, 1.0, 100.0) > TitanFound_Score(100.0, 0.85, 100.0));
	AssertTrue("too far", TitanFound_Score(151.0, 1.0, 140.0) < 0.0);
	AssertTrue("near, but behind the player", TitanFound_Score(120.0, -1.0, 100.0) < 0.0);
}

/** Only what is worn in the weapon's own slot goes with it (#1348). */
void Test_WornSlot()
{
	AssertEq("Demoman's boots are primary", TitanFound_WornSlot(405), 0);
	AssertEq("Demoman's shield is secondary", TitanFound_WornSlot(131), 1);
	AssertEq("Gunboats are secondary", TitanFound_WornSlot(133), 1);
	AssertEq("Razorback is secondary", TitanFound_WornSlot(57), 1);
	AssertEq("a hat takes no weapon slot", TitanFound_WornSlot(116), -1);
}

/** Exact stats (#1348): every plain number as it is, good or bad; never the address of a text. */
void Test_IsStat()
{
	AssertTrue("a bonus", TitanFound_IsStat(2, "", false, 1.5));
	AssertTrue("a big bonus is not capped", TitanFound_IsStat(2, "", false, 2000.0));
	AssertTrue("a drawback too", TitanFound_IsStat(5, "", false, 1.8));
	AssertTrue("zero", TitanFound_IsStat(15, "", false, 0.0));
	AssertTrue("below zero", TitanFound_IsStat(125, "float", false, -25.0));
	AssertFalse("text", TitanFound_IsStat(675, "string", false, 1.0));
	AssertFalse("a counter", TitanFound_IsStat(214, "", true, 0.0));
	AssertFalse("more than the inventory takes", TitanFound_IsStat(2, "", false, 1000001.0));
	AssertFalse("no attribute", TitanFound_IsStat(0, "", false, 1.0));
}

void Test_AddLook()
{
	int attrs[4];
	float values[4];
	attrs[0] = 2;
	values[0] = 1.5;
	int count = TitanFound_AddLook(attrs, values, 1, sizeof(attrs), 7);
	AssertEq("the stat and the two looks", count, 3);
	AssertEq("the stat stays", attrs[0], 2);
	AssertTrue("its value too", values[0] == 1.5);
	AssertTrue("the others are looks", TitanFound_IsLook(attrs[1]) && TitanFound_IsLook(attrs[2]));
	AssertTrue("the sheen", values[2] == 7.0);
	AssertFalse("damage is no look", TitanFound_IsLook(2));
	AssertEq("never past the end", TitanFound_AddLook(attrs, values, 3, sizeof(attrs), 7), 3);
	AssertTrue("all TF2 names of one weapon fit, the looks and the gold", TITAN_FOUND_LISTED + 3 <= TITAN_FOUND_ATTRS_MAX);
}

/** 70% base, 20% mythic, 10% exotic (#1656). */
void Test_TierOf()
{
	int count[3];
	for (int i = 0; i < 1000; i++)
	{
		count[view_as<int>(TitanFound_TierOf((float(i) + 0.5) / 1000.0, TITAN_TIER_SHARE_BASE, TITAN_TIER_SHARE_MYTHIC, TITAN_TIER_SHARE_EXOTIC))]++;
	}
	AssertEq("base", count[0], 700);
	AssertEq("mythic", count[1], 200);
	AssertEq("exotic", count[2], 100);
	AssertEq("the lowest roll", TitanFound_TierOf(0.0, 70.0, 20.0, 10.0), TitanWeaponTier_Base);
	AssertEq("the highest roll", TitanFound_TierOf(1.0, 70.0, 20.0, 10.0), TitanWeaponTier_Exotic);
	AssertEq("shares need not make 100", TitanFound_TierOf(0.6, 1.0, 1.0, 0.0), TitanWeaponTier_Mythic);
	AssertEq("no exotic, never one", TitanFound_TierOf(1.0, 70.0, 20.0, 0.0), TitanWeaponTier_Mythic);
	AssertEq("base only", TitanFound_TierOf(1.0, 70.0, 0.0, 0.0), TitanWeaponTier_Base);
	AssertEq("exotic only", TitanFound_TierOf(0.0, 0.0, 0.0, 10.0), TitanWeaponTier_Exotic);
	AssertEq("all off is base", TitanFound_TierOf(0.5, 0.0, 0.0, 0.0), TitanWeaponTier_Base);
	AssertEq("below zero is zero", TitanFound_TierOf(0.5, 1.0, -5.0, 0.0), TitanWeaponTier_Base);
}

/** The names the site stores (KEPT_WEAPON_TIERS). */
void Test_TierName()
{
	char name[8];
	TitanFound_TierName(TitanWeaponTier_Base, name, sizeof(name));
	AssertStrEq("base", name, "base");
	TitanFound_TierName(TitanWeaponTier_Mythic, name, sizeof(name));
	AssertStrEq("mythic", name, "mythic");
	TitanFound_TierName(TitanWeaponTier_Exotic, name, sizeof(name));
	AssertStrEq("exotic", name, "exotic");
}

/** The site refuses a weapon whose robot is out of these bounds, so it must never be sent. */
void Test_LimitRobot()
{
	TitanWeaponRobot robot;
	robot.health = 5000;
	robot.scale = 1.75;
	strcopy(robot.model, sizeof(TitanWeaponRobot::model), "models/bots/heavy_boss/bot_heavy_boss.mdl");
	TitanFound_LimitRobot(robot);
	AssertTrue("a giant stays as it was", robot.health == 5000 && robot.scale == 1.75);
	robot.health = TITAN_ROBOT_HEALTH_MAX + 1;
	robot.scale = 50.0;
	TitanFound_LimitRobot(robot);
	AssertTrue("the most", robot.health == TITAN_ROBOT_HEALTH_MAX && robot.scale == TITAN_ROBOT_SCALE_MAX);
	robot.scale = 0.0;
	TitanFound_LimitRobot(robot);
	AssertTrue("the least", robot.scale == TITAN_ROBOT_SCALE_MIN);
	robot.model[0] = '\0';
	TitanFound_LimitRobot(robot);
	AssertEq("no model: not known", robot.health, 0);
}

/** Dropped and taken again, it is the same weapon: no second roll. */
void Test_MoveRobot()
{
	RobotWeaponItem ground, hands;
	ground.here = true;
	ground.maxDurability = 900;
	ground.tier = TitanWeaponTier_Exotic;
	ground.robot.health = 5000;
	ground.robot.attrCount = 1;
	ground.robot.attrs[0] = 107;
	ground.robot.values[0] = 0.5;
	ground.robot.wave = 4;
	strcopy(ground.robot.name, sizeof(TitanWeaponRobot::name), "Giant Soldier");
	strcopy(ground.robot.mission, sizeof(TitanWeaponRobot::mission), "mvm_coaltown_advanced");
	AssertTrue("it moves", RobotWeapon_Move(ground, hands));
	AssertEq("its tier", hands.tier, TitanWeaponTier_Exotic);
	AssertEq("its robot's health", hands.robot.health, 5000);
	AssertTrue("its robot's attributes", hands.robot.attrCount == 1 && hands.robot.attrs[0] == 107 && hands.robot.values[0] == 0.5);
	AssertEq("its wave", hands.robot.wave, 4);
	AssertStrEq("who carried it", hands.robot.name, "Giant Soldier");
	AssertStrEq("its mission", hands.robot.mission, "mvm_coaltown_advanced");
}

void Test_KeptDefindex()
{
	AssertEq("TF2's stock bat is 0", TitanFound_KeptDefindex(0), 190);
	AssertEq("the others as they are", TitanFound_KeptDefindex(202), 202);
}

void Test_Title()
{
	char kind[32], title[96];
	TitanFound_KindName("tf_weapon_minigun", kind, sizeof(kind));
	AssertStrEq("minigun", kind, "Minigun");
	TitanFound_KindName("tf_weapon_rocketlauncher_directhit", kind, sizeof(kind));
	AssertStrEq("direct hit", kind, "Direct Hit");
	TitanFound_KindName("tf_weapon_unknown_thing", kind, sizeof(kind));
	AssertStrEq("unknown", kind, "Weapon");
	TitanFound_Title("Giant Heavy", "Minigun", title, sizeof(title));
	AssertStrEq("possessive", title, "Giant Heavy's Minigun");
	TitanFound_Title("Major Bombers", "Grenade Launcher", title, sizeof(title));
	AssertStrEq("ends in s", title, "Major Bombers' Grenade Launcher");
	TitanFound_Title("  ", "Bat", title, sizeof(title));
	AssertStrEq("no name", title, "Robot's Bat");
}
