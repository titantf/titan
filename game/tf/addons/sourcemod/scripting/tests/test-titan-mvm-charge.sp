// Tests of the pure rules of titan-mvm's charged robots (titan-mvm/charge-pure.sp, #883): the
// chance per wave and per defender count, the Overcharge Storm, the tier of a roll, the health,
// damage, size and fire rate factors, the exemptions, the Cursed traits and their heals, the
// Volatile blast, the kill XP and the body fire (#1461). Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include <titan/giant>
#include "../titan-mvm/charge-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm charged robots",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/charge-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-charge");
	Tests_Run("Charge_PerMille", Test_PerMille);
	Tests_Run("Charge_ForDefenders", Test_ForDefenders);
	Tests_Run("Charge_StormPerMille", Test_StormPerMille);
	Tests_Run("Charge_ForRoll", Test_ForRoll);
	Tests_Run("Charge_HealthFactor", Test_HealthFactor);
	Tests_Run("Charge_MaxHealth", Test_MaxHealth);
	Tests_Run("Charge_BaseHealth", Test_BaseHealth);
	Tests_Run("Charge_IsStill", Test_IsStill);
	Tests_Run("Charge_Scale", Test_Scale);
	Tests_Run("Charge_FireRateValue", Test_FireRate);
	Tests_Run("Charge_IsExemptRobot", Test_Exempt);
	Tests_Run("Charge_TraitPair", Test_TraitPair);
	Tests_Run("Charge_TraitLine", Test_TraitLine);
	Tests_Run("Charge_Heals", Test_Heals);
	Tests_Run("Charge_BlastDamage", Test_Blast);
	Tests_Run("Charge_KillXp", Test_KillXp);
	Tests_Run("Charge_NoticeDue", Test_NoticeDue);
	Tests_Run("Charge names", Test_Names);
	Tests_Run("Charge_PickEffects", Test_PickEffects);
	Tests_Run("Charge fires", Test_Fires);
	Tests_Run("Charge_CapXp", Test_CapXp);
	Tests_Run("Charge_PayCapped", Test_PayCapped);
	Tests_Run("Charge guests", Test_Guest);
	Tests_Run("Charge_GuestTag", Test_GuestTag);
	Tests_End();
}

/** A float in thousandths, so AssertEq can compare it. */
static int Milli(float value)
{
	return RoundToNearest(value * 1000.0);
}

void Test_PerMille()
{
	AssertEq("wave 1", Charge_PerMille(1, 15.0, 1.5, 30.0), 150);
	AssertEq("wave 3", Charge_PerMille(3, 15.0, 1.5, 30.0), 180);
	AssertEq("capped", Charge_PerMille(40, 15.0, 1.5, 30.0), 300);
	AssertEq("wave 0 is wave 1", Charge_PerMille(0, 15.0, 1.5, 30.0), 150);
	AssertEq("off", Charge_PerMille(5, 0.0, 0.0, 30.0), 0);
	AssertEq("never over 1000", Charge_PerMille(1, 150.0, 0.0, 200.0), 1000);
}

void Test_ForDefenders()
{
	AssertEq("full team", Charge_ForDefenders(150, 1.0), 150);
	AssertEq("half", Charge_ForDefenders(150, 0.5), 75);
	AssertEq("quarter", Charge_ForDefenders(200, 0.25), 50);
	AssertEq("no cut below 0", Charge_ForDefenders(200, -1.0), 0);
}

void Test_StormPerMille()
{
	AssertEq("3x", Charge_StormPerMille(150), 450);
	AssertEq("capped at 600", Charge_StormPerMille(300), 600);
	AssertEq("none stays none", Charge_StormPerMille(0), 0);
}

void Test_ForRoll()
{
	AssertEq("low roll Overclocked", Charge_ForRoll(1, false, true), CHARGE_OVER);
	AssertEq("85 Overclocked", Charge_ForRoll(85, false, true), CHARGE_OVER);
	AssertEq("86 Australium", Charge_ForRoll(86, false, true), CHARGE_MEGA);
	AssertEq("97 Australium", Charge_ForRoll(97, false, true), CHARGE_MEGA);
	AssertEq("98 Cursed", Charge_ForRoll(98, false, true), CHARGE_CHAOS);
	AssertEq("Cursed off is Australium", Charge_ForRoll(100, false, false), CHARGE_MEGA);
	AssertEq("storm 71 Australium", Charge_ForRoll(71, true, true), CHARGE_MEGA);
	AssertEq("storm 93 Cursed", Charge_ForRoll(93, true, true), CHARGE_CHAOS);
}

void Test_HealthFactor()
{
	AssertEq("Overclocked 2x", Milli(Charge_HealthFactor(CHARGE_OVER, false)), 2000);
	AssertEq("Australium 4.5x", Milli(Charge_HealthFactor(CHARGE_MEGA, false)), 4500);
	AssertEq("giant capped 3x", Milli(Charge_HealthFactor(CHARGE_MEGA, true)), 3000);
	AssertEq("giant damage capped", Milli(Charge_DamageFactor(CHARGE_MEGA, true)), 1500);
	AssertEq("Overclocked damage", Milli(Charge_DamageFactor(CHARGE_OVER, false)), 1300);
	AssertEq("no tier", Milli(Charge_HealthFactor(CHARGE_NONE, false)), 1000);
}

void Test_MaxHealth()
{
	AssertEq("x1000 heavy", Charge_MaxHealth(300000, CHARGE_OVER, false), 600000);
	AssertEq("rounds up", Charge_MaxHealth(125, CHARGE_MEGA, false), 563);
	AssertEq("at least 1", Charge_MaxHealth(0, CHARGE_OVER, false), 2);
}

void Test_Scale()
{
	AssertEq("Overclocked", Milli(Charge_Scale(1.0, CHARGE_OVER, false)), 1300);
	AssertEq("Australium capped", Milli(Charge_Scale(1.2, CHARGE_MEGA, false)), 1900);
	AssertEq("giant capped", Milli(Charge_Scale(1.75, CHARGE_MEGA, true)), 1900);
	AssertEq("bigger than the cap keeps it", Milli(Charge_Scale(2.5, CHARGE_OVER, true)), 2500);
	AssertEq("no scale is 1", Milli(Charge_Scale(0.0, CHARGE_NONE, false)), 1000);
	// So whether a charged robot is a giant is g_bChargeGiant, never its size (heads.sp).
	AssertTrue("a small Australium is drawn as big as a giant", Titan_IsGiantBy(false, Charge_Scale(1.0, CHARGE_MEGA, false), false));
}

void Test_FireRate()
{
	AssertEq("Australium on plain", Milli(Charge_FireRateValue(1.0, CHARGE_MEGA)), 769);
	AssertEq("on top of the popfile", Milli(Charge_FireRateValue(0.5, CHARGE_OVER)), 455);
	AssertEq("no tier", Milli(Charge_FireRateValue(0.8, CHARGE_NONE)), 800);
}

void Test_Exempt()
{
	AssertTrue("Sentry Buster", Charge_IsExemptRobot(true, false, "Sentry Buster"));
	AssertTrue("boss bar", Charge_IsExemptRobot(false, true, "Giant Heavy"));
	AssertTrue("legend", Charge_IsExemptRobot(false, false, "Legend IV · Rocketman"));
	AssertFalse("plain robot", Charge_IsExemptRobot(false, false, "Scout"));
	AssertFalse("named Legend only", Charge_IsExemptRobot(false, false, "Legend Scout"));
}

void Test_TraitPair()
{
	int pair = Charge_TraitPair(TRAIT_HASTE, TRAIT_HASTE);
	AssertTrue("first", Charge_HasTrait(pair, TRAIT_HASTE));
	AssertTrue("second moves up", Charge_HasTrait(pair, TRAIT_UBER_PULSE));
	AssertEq("two different", pair, (1 << TRAIT_HASTE) | (1 << TRAIT_UBER_PULSE));
	AssertEq("last pair", Charge_TraitPair(TRAIT_TRAITS - 1, TRAIT_TRAITS - 2), (1 << (TRAIT_TRAITS - 1)) | (1 << (TRAIT_TRAITS - 2)));
	AssertFalse("out of range", Charge_HasTrait(pair, TRAIT_TRAITS));
}

void Test_TraitLine()
{
	char line[96];
	Charge_TraitLine((1 << TRAIT_VAMPIRIC) | (1 << TRAIT_IRONCLAD), line, sizeof(line));
	AssertStrEq("two names", line, "Vampiric and Ironclad");
	Charge_TraitLine(0, line, sizeof(line));
	AssertStrEq("none", line, "");
}

void Test_Heals()
{
	AssertEq("Vampiric half", Charge_VampiricHeal(100.0, 100000), 50);
	AssertEq("Vampiric capped at 5%", Charge_VampiricHeal(100000.0, 100000), 5000);
	AssertEq("no damage", Charge_VampiricHeal(0.0, 1000), 0);
	AssertEq("Regenerating 2%", Charge_RegenHeal(500000), 10000);
	AssertEq("Regenerating at least 1", Charge_RegenHeal(10), 1);
	AssertEq("healed to max", Charge_Healed(990, 50, 1000), 1000);
	AssertEq("healed", Charge_Healed(500, 50, 1000), 550);
	AssertEq("over max stays", Charge_Healed(1200, 50, 1000), 1200);
}

void Test_Blast()
{
	AssertEq("centre 25%", RoundToNearest(Charge_BlastDamage(400000, 25.0, 0.0, 200.0)), 100000);
	AssertEq("edge half", RoundToNearest(Charge_BlastDamage(400000, 25.0, 200.0, 200.0)), 50000);
	AssertEq("past the edge", RoundToNearest(Charge_BlastDamage(400000, 25.0, 201.0, 200.0)), 0);
	AssertEq("capped at 75%", RoundToNearest(Charge_CapBlast(100000.0, 2000, 75.0)), 1500);
	AssertEq("no cap", RoundToNearest(Charge_CapBlast(100000.0, 2000, 0.0)), 100000);
}

void Test_KillXp()
{
	AssertEq("Overclocked", Charge_KillXp(5, CHARGE_OVER, false), 5);
	AssertEq("Australium 3x", Charge_KillXp(5, CHARGE_MEGA, false), 15);
	AssertEq("Cursed 6x", Charge_KillXp(5, CHARGE_CHAOS, false), 30);
	AssertEq("storm half again", Charge_KillXp(10, CHARGE_OVER, true), 15);
	AssertEq("no tier", Charge_KillXp(5, CHARGE_NONE, false), 0);
}

void Test_NoticeDue()
{
	AssertTrue("first", Charge_NoticeDue(5.0, 0.0, 10.0));
	AssertFalse("too soon", Charge_NoticeDue(5.0, 12.0, 10.0));
	AssertTrue("left from the last map", Charge_NoticeDue(5.0, 400.0, 10.0));
}

void Test_Names()
{
	AssertStrEq("tier 1", g_sChargeNames[CHARGE_OVER], "Overclocked");
	AssertStrEq("tier 2", g_sChargeNames[CHARGE_MEGA], "Australium");
	AssertStrEq("tier 3", g_sChargeNames[CHARGE_CHAOS], "Cursed");
	AssertStrEq("an Australium", g_sChargeArticles[CHARGE_MEGA], "an");
	AssertStrEq("a Cursed", g_sChargeArticles[CHARGE_CHAOS], "a");
	char name[48];
	Charge_NameText(CHARGE_MEGA, "Soldier", name, sizeof(name));
	AssertStrEq("above the head", name, "Australium Soldier");
	Charge_NameText(CHARGE_OVER, "Giant Engineer", name, sizeof(name));
	AssertStrEq("the longest name fits", name, "Overclocked Giant Engineer");
}

void Test_CapXp()
{
	AssertEq("first kill", Charge_CapXp(150, 0, 1000), 150);
	AssertEq("up to the cap", Charge_CapXp(500, 700, 1000), 300);
	AssertEq("at the cap", Charge_CapXp(150, 1000, 1000), 0);
	AssertEq("no cap", Charge_CapXp(500, 5000, 0), 500);
	AssertEq("nothing to pay", Charge_CapXp(0, 0, 1000), 0);
}

void Test_PayCapped()
{
	StringMap paid = new StringMap();
	AssertEq("first robot", Charge_PayCapped(paid, 1001, 120, 240), 120);
	AssertEq("up to the cap", Charge_PayCapped(paid, 1001, 200, 240), 120);
	AssertEq("the same account after a reconnect", Charge_PayCapped(paid, 1001, 120, 240), 0);
	AssertEq("another player has their own", Charge_PayCapped(paid, 1002, 60, 240), 60);
	paid.Clear();
	AssertEq("the next map", Charge_PayCapped(paid, 1001, 60, 240), 60);
	delete paid;
}

void Test_Guest()
{
	AssertEq("Cursed first", Charge_GuestTier(10, 25, 10, true), CHARGE_CHAOS);
	AssertEq("then Australium", Charge_GuestTier(11, 25, 10, true), CHARGE_MEGA);
	AssertEq("up to both shares", Charge_GuestTier(35, 25, 10, true), CHARGE_MEGA);
	AssertEq("the rest Overclocked", Charge_GuestTier(36, 25, 10, true), CHARGE_OVER);
	AssertEq("no Cursed when they are off", Charge_GuestTier(1, 25, 10, false), CHARGE_MEGA);
	AssertEq("8 players", Charge_GuestHealth(8, 300, 60, 1.0), 780);
	AssertEq("x1000", Charge_GuestHealth(8, 300, 60, 20.0), 15600);
	AssertEq("nobody", Charge_GuestHealth(0, 300, 60, 1.0), 300);
	AssertEq("no factor under 1", Charge_GuestHealth(0, 300, 60, 0.0), 300);
	AssertTrue("due", Charge_GuestDue(360.0, 360.0, 4, 4));
	AssertFalse("too soon", Charge_GuestDue(359.0, 360.0, 12, 4));
	AssertFalse("too few players", Charge_GuestDue(900.0, 360.0, 3, 4));
	AssertFalse("interval 0 is off", Charge_GuestDue(9000.0, 0.0, 12, 4));
}

void Test_PickEffects()
{
	int tiers[6] = { CHARGE_NONE, CHARGE_OVER, CHARGE_OVER, CHARGE_CHAOS, CHARGE_MEGA, CHARGE_OVER };
	bool has[6] = { false, false, true, false, false, false };
	bool give[6];
	Charge_PickEffects(tiers, has, give, 6, 3);
	AssertTrue("Cursed first", give[3]);
	AssertTrue("then Australium", give[4]);
	AssertTrue("the Overclocked robot that has one keeps it", give[2]);
	AssertFalse("no more than the most", give[1]);
	AssertFalse("not a plain robot", give[0]);
	Charge_PickEffects(tiers, has, give, 6, 1);
	AssertTrue("one goes to Cursed", give[3]);
	AssertFalse("taken from Overclocked", give[2]);
	Charge_PickEffects(tiers, has, give, 6, 0);
	AssertFalse("0 is off", give[3]);
}

/** An overheal is no max health (#3377); a guest's health is set right before its charge. */
void Test_BaseHealth()
{
	AssertEq("full", Charge_BaseHealth(300, 300, false), 300);
	AssertEq("hurt", Charge_BaseHealth(120, 300, false), 300);
	AssertEq("overhealed", Charge_BaseHealth(450, 300, false), 300);
	AssertEq("overhealed giant", Charge_BaseHealth(7400, 5000, false), 5000);
	AssertEq("health without a max", Charge_BaseHealth(5000, 300, false), 5000);
	AssertEq("guest", Charge_BaseHealth(400, 300, true), 400);
}

/** The charge puts back what the game took (#3373) and leaves what somebody else set (#3374). */
void Test_IsStill()
{
	AssertTrue("a giant's boosted speed", Charge_IsStill(0.5 * 1.15, 0.5 * 1.15));
	AssertTrue("a size, rounded by the input", Charge_IsStill(1.733, 1.7325));
	AssertFalse("back to the mission's speed", Charge_IsStill(0.5, 0.5 * 1.15));
	AssertFalse("a legend's speed", Charge_IsStill(0.6, 0.5 * 1.15));
	AssertFalse("nothing set", Charge_IsStill(0.0, 0.0));
}

/** What a guest's bot carries: staff's own robots stay apart from the normal ones, so they count for no contract (#1715). */
void Test_GuestTag()
{
	for (int tier = CHARGE_OVER; tier <= CHARGE_CHAOS; tier++)
	{
		for (int form = 0; form < 4; form++)
		{
			bool burst = (form & 1) != 0;
			bool staff = (form & 2) != 0;
			int tag = Charge_GuestTag(tier, burst, staff);
			AssertEq("tier", Charge_GuestTagTier(tag), tier);
			AssertTrue("burst", Charge_GuestTagIsBurst(tag) == burst);
			AssertTrue("staff", Charge_GuestTagIsStaff(tag) == staff);
		}
	}
}

void Test_Fires()
{
	AssertEq("no fire without a tier", Charge_FireSystems(CHARGE_NONE), 0);
	AssertEq("no particles without a tier", Charge_FireParticles(CHARGE_NONE), 0);
	AssertEq("Overclocked", Charge_FireSystems(CHARGE_OVER), 2);
	AssertEq("Australium", Charge_FireSystems(CHARGE_MEGA), 3);
	AssertEq("Cursed", Charge_FireSystems(CHARGE_CHAOS), 4);
	AssertEq("Overclocked particles", Charge_FireParticles(CHARGE_OVER), 240);
	AssertEq("Australium particles", Charge_FireParticles(CHARGE_MEGA), 340);
	AssertEq("Cursed particles, the most", Charge_FireParticles(CHARGE_CHAOS), 475);
	for (int fire = 0; fire < CHARGE_FIRES; fire++)
	{
		AssertTrue(g_sChargeFires[fire], Charge_ValidTier(g_iChargeFireTier[fire]) && g_iChargeFireParticles[fire] > 0);
	}
}
