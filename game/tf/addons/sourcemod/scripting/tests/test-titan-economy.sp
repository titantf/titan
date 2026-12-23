// Tests of titan-economy's pure logic (titan-economy/pure.sp): counter keys,
// milli-XP, the AFK share, boost labels, supercharge tiers and the display
// formatting. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/number>
#include <titan/common/format>
#include <titan/level>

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
	Tests_Run("Economy_ReasonLabel", Test_ReasonLabel);
	Tests_Run("Economy_RebirthEstimate", Test_RebirthEstimate);
	Tests_Run("level text (include/titan/level.inc)", Test_LevelText);
	Tests_Run("Boosts_Label", Test_BoostLabel);
	Tests_Run("Boosts_TierFor", Test_TierFor);
	Tests_Run("Boosts_MvMPct", Test_MvMPct);
	Tests_Run("Display_RarityColor", Test_RarityColor);
	Tests_Run("Display_Xp", Test_DisplayXp);
	Tests_Run("Display_Progression", Test_Progression);
	Tests_Run("Titan_FormatBalance", Test_FormatBalance);
	Tests_Run("Titan_StringToIntClamped", Test_StringToIntClamped);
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
	Economy_XpCounterKey("kill", key, sizeof(key));
	AssertStrEq("xp key (an AFK earner too, #799)", key, "xp:kill");
	Economy_XpCounterKey("kill", key, sizeof(key), true);
	AssertStrEq("xp key for a kill on an AFK player", key, "xp:kill:afkVictim");
	Economy_StatCounterKey("robotDeaths", key, sizeof(key));
	AssertStrEq("stat key", key, "stat:robotDeaths");
	Economy_StatCounterKey("giantsKilled", key, sizeof(key));
	AssertStrEq("season stat key (#472)", key, "stat:giantsKilled");
	Economy_AmountCounterKey("damage", key, sizeof(key));
	AssertStrEq("amount key", key, "amount:damage");
	Economy_AmountCounterKey("creditsCollected", key, sizeof(key));
	AssertStrEq("amount key, camel case", key, "amount:creditsCollected");
}

void Test_ReasonLabel()
{
	char label[64];
	Economy_ReasonLabel("giantKill", label, sizeof(label));
	AssertStrEq("special robot (#1544)", label, "Special Robot Destroyed");
	Economy_ReasonLabel("giantAssist", label, sizeof(label));
	AssertStrEq("special robot assist", label, "Special Robot: Assist");
	Economy_ReasonLabel("tribute", label, sizeof(label));
	AssertStrEq("the last of the list", label, "Paid Tribute");
	Economy_ReasonLabel("someNewReason", label, sizeof(label));
	AssertStrEq("never the internal name", label, "Bonus");
}

void Test_RebirthEstimate()
{
	AssertEq("no rebirth", Economy_RebirthEstimate(10000, 100), 0);
	AssertEq("1.5x adds half", Economy_RebirthEstimate(10000, 150), 5000);
	AssertEq("2.5x", Economy_RebirthEstimate(1000, 250), 1500);
	AssertEq("nothing earned", Economy_RebirthEstimate(0, 300), 0);
	AssertEq("rounds down", Economy_RebirthEstimate(325, 150), 162);
}

void Test_LevelText()
{
	char text[TITAN_LEVEL_TEXT];
	TitanLevel_Format(12, 0, text, sizeof(text));
	AssertStrEq("no rebirth: the bare level", text, "12");
	TitanLevel_Format(1234, 0, text, sizeof(text));
	AssertStrEq("no rebirth: grouped", text, "1,234");
	TitanLevel_Format(12, 3, text, sizeof(text));
	AssertStrEq("R mark", text, "R3 · 12");
	TitanLevel_Format(1234, 1, text, sizeof(text), false);
	AssertStrEq("ungrouped", text, "R1 · 1234");
	TitanLevel_FormatChat(12, 0, "FFFFFF", text, sizeof(text));
	AssertStrEq("chat without a rebirth", text, "12");
	TitanLevel_FormatChat(12, 2, "FFFFFF", text, sizeof(text));
	AssertStrEq("chat R mark in its colour", text, "\x078847FFR2\x07FFFFFF · 12");
	TitanLevel_Format(12, 0, text, sizeof(text), _, 7);
	AssertStrEq("season level", text, "12 · Season Lvl 7");
	TitanLevel_Format(1234, 3, text, sizeof(text), false, 1234);
	AssertStrEq("R mark and season level", text, "R3 · 1234 · Season Lvl 1,234");
	TitanLevel_FormatChat(12, 0, "FFFFFF", text, sizeof(text), _, 3);
	AssertStrEq("chat season level in Tin", text, "12 · \x07A7B0B7Season Lvl 3\x07FFFFFF");
	TitanLevel_FormatChat(12, 2, "CCCCCC", text, sizeof(text), _, 52);
	AssertStrEq("chat R mark and Australium season level", text, "\x078847FFR2\x07CCCCCC · 12 · \x07FFB857Season Lvl 52\x07CCCCCC");
	TitanLevel_SeasonColor(5, text, sizeof(text));
	AssertStrEq("Bronze from 5", text, "C47B3F");
	TitanLevel_SeasonColor(29, text, sizeof(text));
	AssertStrEq("Silver to 29", text, "CFD7DE");
	TitanLevel_SeasonColor(30, text, sizeof(text));
	AssertStrEq("Gold from 30", text, "F3C14B");
	AssertTrue("milestone 15", TitanLevel_SeasonMilestone(15));
	AssertTrue("milestone 150", TitanLevel_SeasonMilestone(150));
	AssertFalse("no milestone 16", TitanLevel_SeasonMilestone(16));
	TitanLevel_RebirthName(3, text, sizeof(text));
	AssertStrEq("rebirth name", text, "Rebirth III");
	TitanLevel_RebirthName(14, text, sizeof(text));
	AssertStrEq("rebirth name XIV", text, "Rebirth XIV");
	AssertEq("level of 0 XP", TitanLevel_FromXp(0), 1);
	AssertEq("level of 25,000 XP", TitanLevel_FromXp(25000), 25);
	AssertEq("level of 65,000 XP", TitanLevel_FromXp(65000), 27);
	AssertEq("shown XP", TitanLevel_ShownXp(70000, 65000), 5000);
	AssertEq("shown XP never below 0", TitanLevel_ShownXp(100, 500), 0);
	AssertEq("first rule", TITAN_REBIRTH_LEVELS[TitanLevel_RuleIndex(1)], 150);
	AssertEq("rule 9 repeats the fifth", TITAN_REBIRTH_LEVELS[TitanLevel_RuleIndex(9)], 450);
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

void Test_MvMPct()
{
	AssertEq("empty server", Boosts_MvMPct(0, 10), 100);
	AssertEq("half full", Boosts_MvMPct(5, 10), 100);
	AssertEq("6 of 10", Boosts_MvMPct(6, 10), 140);
	AssertEq("9 of 10", Boosts_MvMPct(9, 10), 260);
	AssertEq("full", Boosts_MvMPct(10, 10), 300);
	AssertEq("5 of 6", Boosts_MvMPct(5, 6), 230);
	AssertEq("1 slot reported is not full with 1", Boosts_MvMPct(1, 1), 100);
	AssertEq("unknown slots need 10", Boosts_MvMPct(9, -1), 260);
	AssertEq("32 slots clamp to 10", Boosts_MvMPct(10, 32), 300);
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
	Display_RarityColor("Holy", color, sizeof(color));
	AssertStrEq("Holy (crafted rarity, #821)", color, "1AA691");
	Display_RarityColor("Lost", color, sizeof(color));
	AssertStrEq("Lost (site colour, #821)", color, "0BB2D4");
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

// #816: a wallet past 32 bits showed "-$0.01"; a balance never shows a minus.
void Test_FormatBalance()
{
	char text[40];
	Titan_FormatBalance("123456789012", text, sizeof(text));
	AssertStrEq("past 32 bits", text, "$1,234,567,890.12");
	Titan_FormatBalance("4294967295", text, sizeof(text));
	AssertStrEq("unsigned 32-bit max", text, "$42,949,672.95");
	Titan_FormatBalance("125050", text, sizeof(text));
	AssertStrEq("grouped", text, "$1,250.50");
	Titan_FormatBalance("1234", text, sizeof(text));
	AssertStrEq("dollars and cents", text, "$12.34");
	Titan_FormatBalance("5", text, sizeof(text));
	AssertStrEq("one digit", text, "$0.05");
	Titan_FormatBalance("0", text, sizeof(text));
	AssertStrEq("zero", text, "$0.00");
	Titan_FormatBalance("000120", text, sizeof(text));
	AssertStrEq("leading zeros", text, "$1.20");
	Titan_FormatBalance("-1", text, sizeof(text));
	AssertStrEq("negative never shows a minus", text, "$0.00");
	Titan_FormatBalance("", text, sizeof(text));
	AssertStrEq("missing", text, "$0.00");
	Titan_FormatBalance("12a", text, sizeof(text));
	AssertStrEq("not a number", text, "$0.00");
	AssertEq("whole dollars past 32 bits", Titan_BalanceDollars("123456789012"), 1234567890);
	AssertEq("whole dollars", Titan_BalanceDollars("125050"), 1250);
	AssertEq("under a dollar", Titan_BalanceDollars("99"), 0);
	AssertEq("negative dollars", Titan_BalanceDollars("-500"), 0);
}

void Test_StringToIntClamped()
{
	AssertEq("past 32 bits clamps high", Titan_StringToIntClamped("123456789012"), cellmax);
	AssertEq("unsigned max clamps high", Titan_StringToIntClamped("4294967295"), cellmax);
	AssertEq("just past cellmax", Titan_StringToIntClamped("2147483648"), cellmax);
	AssertEq("cellmax", Titan_StringToIntClamped("2147483647"), cellmax);
	AssertEq("cellmin", Titan_StringToIntClamped("-2147483648"), cellmin);
	AssertEq("far negative clamps low", Titan_StringToIntClamped("-99999999999"), cellmin);
	AssertEq("plain", Titan_StringToIntClamped("125050"), 125050);
	AssertEq("negative", Titan_StringToIntClamped("-42"), -42);
	AssertEq("leading zeros", Titan_StringToIntClamped("0000000000012"), 12);
	AssertEq("empty", Titan_StringToIntClamped(""), 0);
}
