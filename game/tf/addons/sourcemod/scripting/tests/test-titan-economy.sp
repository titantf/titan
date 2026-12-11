// Tests of titan-economy's pure logic (titan-economy/pure.sp): counter keys,
// milli-XP, the AFK share, boost labels, supercharge tiers and the display
// formatting. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/number>

#include "harness.sp"
#include "../titan-economy/pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-economy",
	author = "Titan",
	description = "SourceMod tests of titan-economy/pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-economy");
	Tests_Run("Awards_Milli", Test_Milli);
	Tests_Run("counter keys", Test_CounterKeys);
	Tests_Run("Economy_AfkEstimate", Test_AfkEstimate);
	Tests_Run("Boosts_Label", Test_BoostLabel);
	Tests_Run("Boosts_TierFor", Test_TierFor);
	Tests_Run("Display_RarityColor", Test_RarityColor);
	Tests_Run("Display_Xp", Test_DisplayXp);
	Tests_Run("Display_Progression", Test_Progression);
	Tests_End();
}

void Test_Milli()
{
	AssertEq("1 XP", Awards_Milli(1.0), 1000);
	AssertEq("3 XP (giant assist)", Awards_Milli(3.0), 3000);
	AssertEq("0.325 XP", Awards_Milli(0.325), 325);
	AssertEq("0.1625 XP (robot assist) rounds up", Awards_Milli(0.1625), 163);
	AssertEq("0 XP", Awards_Milli(0.0), 0);
}

void Test_CounterKeys()
{
	char key[96];
	Economy_XpCounterKey("kill", false, key, sizeof(key));
	AssertStrEq("xp key", key, "xp:kill");
	Economy_XpCounterKey("kill", true, key, sizeof(key));
	AssertStrEq("xp key while AFK", key, "xp:kill:afk");
	Economy_XpCounterKey("kill", true, key, sizeof(key), true);
	AssertStrEq("xp key for a kill on an AFK player", key, "xp:kill:afkVictim");
	Economy_StatCounterKey("robotDeaths", key, sizeof(key));
	AssertStrEq("stat key", key, "stat:robotDeaths");
}

void Test_AfkEstimate()
{
	AssertEq("active player keeps all", Economy_AfkEstimate(1500, false), 1500);
	AssertEq("AFK player keeps 20 percent", Economy_AfkEstimate(1500, true), 300);
	AssertEq("AFK share rounds down", Economy_AfkEstimate(4, true), 0);
}

void Test_BoostLabel()
{
	char label[16];
	Boosts_Label(50, label, sizeof(label));
	AssertStrEq("below 100", label, "+50％");
	Boosts_Label(200, label, sizeof(label));
	AssertStrEq("whole multiple", label, "2X");
	Boosts_Label(100, label, sizeof(label));
	AssertStrEq("100", label, "1X");
	Boosts_Label(150, label, sizeof(label));
	AssertStrEq("tenths", label, "1.5X");
	Boosts_Label(125, label, sizeof(label));
	AssertStrEq("hundredths", label, "1.25X");
}

void Test_TierFor()
{
	int tiers[6] = { 1800, 3600, 7200, 10800, 14400, 21600 };
	AssertEq("just joined", Boosts_TierFor(0.0, tiers, sizeof(tiers)), -1);
	AssertEq("one second short", Boosts_TierFor(1799.0, tiers, sizeof(tiers)), -1);
	AssertEq("30 minutes", Boosts_TierFor(1800.0, tiers, sizeof(tiers)), 0);
	AssertEq("between tiers", Boosts_TierFor(7199.0, tiers, sizeof(tiers)), 1);
	AssertEq("past the last tier", Boosts_TierFor(30000.0, tiers, sizeof(tiers)), 5);
}

void Test_RarityColor()
{
	char color[16];
	Display_RarityColor("Uncommon", color, sizeof(color));
	AssertStrEq("Uncommon", color, "00AA4C");
	Display_RarityColor("Mythic", color, sizeof(color));
	AssertStrEq("Mythic", color, "FFD700");
	Display_RarityColor("Titanium", color, sizeof(color));
	AssertStrEq("Titanium", color, "EB4B4B");
	Display_RarityColor("uncommon", color, sizeof(color));
	AssertStrEq("case sensitive, falls back to common", color, "7E7E7E");
	Display_RarityColor("", color, sizeof(color));
	AssertStrEq("empty is common", color, "7E7E7E");
}

void Test_DisplayXp()
{
	char text[24];
	Display_Xp(325, text, sizeof(text));
	AssertStrEq("below 1 XP", text, "0.325");
	Display_Xp(999, text, sizeof(text));
	AssertStrEq("just below 1 XP", text, "0.999");
	Display_Xp(1000, text, sizeof(text));
	AssertStrEq("1 XP", text, "1");
	Display_Xp(1500, text, sizeof(text));
	AssertStrEq("whole XP only", text, "1");
	Display_Xp(1234567, text, sizeof(text));
	AssertStrEq("grouped", text, "1,234");
	Display_Xp(0, text, sizeof(text));
	AssertStrEq("zero", text, "0");
}

void Test_Progression()
{
	char text[48];
	Display_Progression(0, text, sizeof(text));
	AssertStrEq("new player", text, "[0/1,000]");
	Display_Progression(1500, text, sizeof(text));
	AssertStrEq("early levels span 1,000", text, "[500/1,000]");
	Display_Progression(25000, text, sizeof(text));
	AssertStrEq("25,000 is still early", text, "[0/1,000]");
	Display_Progression(25001, text, sizeof(text));
	AssertStrEq("later levels span 20,000", text, "[1/20,000]");
	Display_Progression(70000, text, sizeof(text));
	AssertStrEq("later level", text, "[5,000/20,000]");
}
