// Tests of the pure rules of titan-mvm's gauntlet perks (titan-mvm/perks-pure.sp, #883): what each
// perk does, how often the better ones are offered and which three a defender may pick from. Run by
// `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/perks-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm gauntlet perks",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/perks-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-perks");
	Tests_Run("Perks_Name and Perks_Line", Test_Texts);
	Tests_Run("Perks_MaxLevel", Test_Levels);
	Tests_Run("Perks_Title", Test_Title);
	Tests_Run("Perks_OfferQuality", Test_OfferQuality);
	Tests_Run("Perks_RollOffer", Test_RollOffer);
	Tests_Run("Perks_RollOffer with few left", Test_RollFew);
	Tests_Run("Perks_DefaultSlot and Perks_IsWasted", Test_Wasted);
	Tests_Run("Perks_DamageOut and Perks_DamageIn", Test_Damage);
	Tests_Run("Perks_MaxHealth", Test_MaxHealth);
	Tests_Run("Perks_PhoenixDamage", Test_Phoenix);
	Tests_Run("Perks_WaveGives", Test_WaveGives);
	Tests_End();
}

bool Near(float got, float want)
{
	return FloatAbs(got - want) < 0.001;
}

void Test_Texts()
{
	char text[64];
	for (int perk = 0; perk < PERKS_COUNT; perk++)
	{
		Perks_Name(perk, text, sizeof(text));
		AssertTrue("every perk has a name", text[0] != '\0');
		for (int level = 1; level <= Perks_MaxLevel(perk); level++)
		{
			Perks_Line(perk, level, text, sizeof(text));
			AssertTrue("every level has a line", text[0] != '\0');
			AssertTrue("the line fits the menu", strlen(text) <= 32);
		}
	}
	Perks_Line(PERKS_QUICK_HANDS, 2, text, sizeof(text));
	AssertStrEq("the line counts the level", text, "30% shorter reloads");
	Perks_Line(PERKS_SECOND_WIND, 1, text, sizeof(text));
	AssertStrEq("one hit", text, "Survive 1 deadly hit a wave");
	Perks_Line(PERKS_SECOND_WIND, 2, text, sizeof(text));
	AssertStrEq("two hits", text, "Survive 2 deadly hits a wave");
	Perks_Line(PERKS_PHOENIX, 1, text, sizeof(text));
	AssertStrEq("once a wave (#3778)", text, "Explode, back in 10 s, 1x a wave");
	Perks_Name(-1, text, sizeof(text));
	AssertStrEq("no perk", text, "");
}

void Test_Levels()
{
	AssertEq("the last Unique perk", Perks_MaxLevel(PERKS_THICK_SKIN), 3);
	AssertEq("the first Strange perk", Perks_MaxLevel(PERKS_BLOODTHIRST), 2);
	AssertEq("the last Strange perk", Perks_MaxLevel(PERKS_SCAVENGER), 2);
	AssertEq("the first Unusual perk", Perks_MaxLevel(PERKS_GLASS_CANNON), 1);
	AssertEq("the last Unusual perk", Perks_MaxLevel(PERKS_PHOENIX), 1);
}

void Test_Title()
{
	char title[32];
	Perks_Title(PERKS_QUICK_HANDS, 1, title, sizeof(title));
	AssertStrEq("level 1", title, "Quick Hands I");
	Perks_Title(PERKS_QUICK_HANDS, 2, title, sizeof(title));
	AssertStrEq("level 2", title, "Quick Hands II");
	Perks_Title(PERKS_SANDBAG, 3, title, sizeof(title));
	AssertStrEq("level 3", title, "Sandbag Plating III");
	Perks_Title(PERKS_PHOENIX, 1, title, sizeof(title));
	AssertStrEq("only one level", title, "Phoenix");
}

void Test_OfferQuality()
{
	AssertEq("wave 1 is Unique", Perks_OfferQuality(1, 0), PERKS_UNIQUE);
	AssertEq("Strange from wave 2", Perks_OfferQuality(2, 0), PERKS_STRANGE);
	AssertEq("a quarter of wave 3", Perks_OfferQuality(3, 24), PERKS_STRANGE);
	AssertEq("the rest of wave 3", Perks_OfferQuality(3, 25), PERKS_UNIQUE);
	AssertEq("Unusual from wave 4", Perks_OfferQuality(4, 11), PERKS_UNUSUAL);
	AssertEq("then Strange", Perks_OfferQuality(4, 12), PERKS_STRANGE);
	AssertEq("the last Strange roll", Perks_OfferQuality(8, 41), PERKS_STRANGE);
	AssertEq("the rest of wave 8", Perks_OfferQuality(8, 42), PERKS_UNIQUE);
}

void Test_RollOffer()
{
	int levels[PERKS_COUNT], offers[PERKS_OFFERS];
	bool excluded[PERKS_COUNT];
	int unique[PERKS_OFFERS] = { PERKS_UNIQUE, ... };
	int first[PERKS_OFFERS];
	AssertEq("three perks", Perks_RollOffer(levels, excluded, unique, first, offers), 3);
	AssertEq("the first", offers[0], PERKS_QUICK_HANDS);
	AssertEq("no perk twice", offers[1], PERKS_SANDBAG);
	AssertEq("nor three times", offers[2], PERKS_STEADY_AIM);

	levels[PERKS_QUICK_HANDS] = 3;
	levels[PERKS_STEADY_AIM] = 2;
	excluded[PERKS_SANDBAG] = true;
	AssertEq("still three", Perks_RollOffer(levels, excluded, unique, first, offers), 3);
	AssertEq("not the full nor the excluded one", offers[0], PERKS_STEADY_AIM);
	AssertEq("the next", offers[1], PERKS_FLEET_FOOT);

	int mixed[PERKS_OFFERS] = { PERKS_UNUSUAL, PERKS_STRANGE, PERKS_UNIQUE };
	int picks[PERKS_OFFERS] = { 5, 6, 0 };
	AssertEq("a mixed offer", Perks_RollOffer(levels, excluded, mixed, picks, offers), 3);
	AssertEq("picks go round the Unusual ones", offers[0], PERKS_PHOENIX);
	AssertEq("and the Strange ones", offers[1], PERKS_BLOODTHIRST);
	AssertEq("then a Unique one", offers[2], PERKS_STEADY_AIM);
}

void Test_RollFew()
{
	int levels[PERKS_COUNT], offers[PERKS_OFFERS];
	bool excluded[PERKS_COUNT];
	int unusual[PERKS_OFFERS] = { PERKS_UNUSUAL, ... };
	int first[PERKS_OFFERS];
	for (int perk = 0; perk < PERKS_COUNT; perk++)
	{
		levels[perk] = Perks_MaxLevel(perk);
	}
	AssertEq("nothing left", Perks_RollOffer(levels, excluded, unusual, first, offers), 0);
	levels[PERKS_OVERHEAL] = 1;
	levels[PERKS_FLEET_FOOT] = 2;
	AssertEq("two left", Perks_RollOffer(levels, excluded, unusual, first, offers), 2);
	AssertEq("Unique ones first", offers[0], PERKS_FLEET_FOOT);
	AssertEq("then Strange", offers[1], PERKS_OVERHEAL);
}

void Test_Damage()
{
	int levels[PERKS_COUNT];
	AssertTrue("no perk, same damage", Near(Perks_DamageOut(levels, true), 1.0));
	AssertTrue("no perk, same damage taken", Near(Perks_DamageIn(levels), 1.0));
	levels[PERKS_STEADY_AIM] = 3;
	AssertTrue("Steady Aim III", Near(Perks_DamageOut(levels, false), 1.24));
	levels[PERKS_GLASS_CANNON] = 1;
	AssertTrue("bonuses add up", Near(Perks_DamageOut(levels, false), 1.59));
	levels[PERKS_GIANT_SLAYER] = 2;
	AssertTrue("Giant Slayer not on a small robot", Near(Perks_DamageOut(levels, false), 1.59));
	AssertTrue("Giant Slayer on a giant", Near(Perks_DamageOut(levels, true), 1.99));
	levels[PERKS_THICK_SKIN] = 3;
	AssertTrue("Thick Skin III", Near(Perks_DamageIn(levels), 0.79));
}

// Hardcore or No Respawns is voted on after the offer: Phoenix does nothing then (#3258).
void Test_Wasted()
{
	bool excluded[PERKS_COUNT];
	int offers[PERKS_OFFERS] = { PERKS_PHOENIX, PERKS_SANDBAG, PERKS_THICK_SKIN };
	AssertEq("the first perk of the offer", Perks_DefaultSlot(excluded, offers, 3), 0);
	AssertFalse("it works", Perks_IsWasted(excluded, offers, 3, 0));
	excluded[PERKS_PHOENIX] = true;
	AssertEq("the first one that works", Perks_DefaultSlot(excluded, offers, 3), 1);
	AssertTrue("Phoenix is wasted", Perks_IsWasted(excluded, offers, 3, 0));
	AssertFalse("the others are not", Perks_IsWasted(excluded, offers, 3, 1));
	AssertEq("nothing else in the offer", Perks_DefaultSlot(excluded, offers, 1), 0);
	AssertFalse("so it may be picked", Perks_IsWasted(excluded, offers, 1, 0));
	AssertFalse("no such slot", Perks_IsWasted(excluded, offers, 3, 3));
	AssertFalse("nor below", Perks_IsWasted(excluded, offers, 3, -1));
}

void Test_MaxHealth()
{
	int levels[PERKS_COUNT];
	AssertEq("no perk", Perks_MaxHealth(300, levels), 300);
	levels[PERKS_SANDBAG] = 3;
	AssertEq("Sandbag Plating III", Perks_MaxHealth(300, levels), 390);
	AssertEq("a share on x1000", Perks_MaxHealth(300000, levels), 390000);
	levels[PERKS_SANDBAG] = 0;
	levels[PERKS_GLASS_CANNON] = 1;
	AssertEq("Glass Cannon", Perks_MaxHealth(300, levels), 210);
	AssertEq("never 0", Perks_MaxHealth(0, levels), 1);
}

void Test_Phoenix()
{
	AssertTrue("at least 250", Near(Perks_PhoenixDamage(125, false), 250.0));
	AssertTrue("a share of a robot", Near(Perks_PhoenixDamage(1000, false), 600.0));
	AssertTrue("less of a giant", Near(Perks_PhoenixDamage(10000, true), 800.0));
	AssertTrue("a small giant", Near(Perks_PhoenixDamage(1000, true), 250.0));
}

void Test_WaveGives()
{
	int given;
	AssertTrue("wave 1", Perks_WaveGives(1, given));
	given = Perks_WithWave(1, given);
	AssertFalse("wave 1 again", Perks_WaveGives(1, given));
	AssertTrue("wave 4 after a jump ahead", Perks_WaveGives(4, given));
	given = Perks_WithWave(4, given);
	AssertTrue("back to wave 2, not won before", Perks_WaveGives(2, given));
	AssertFalse("wave 4 a second time", Perks_WaveGives(4, given));
	AssertFalse("no wave", Perks_WaveGives(0, 0));
	AssertTrue("a wave without a bit", Perks_WaveGives(31, Perks_WithWave(31, given)));
}
