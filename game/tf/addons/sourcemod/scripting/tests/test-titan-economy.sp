// Tests of titan-economy's pure logic (titan-economy/pure.sp): counter keys,
// milli-XP, the AFK share, multi-kills, boost labels, supercharge tiers and the display
// formatting. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/number>
#include <titan/common/format>
#include <titan/level>
#include <titan/supercharge>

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
	Tests_Run("Economy_MissionXpPaid (#2943)", Test_MissionXpPaid);
	Tests_Run("Economy_NobodyBeaten (#3816)", Test_NobodyBeaten);
	Tests_Run("Economy_RebirthEstimate", Test_RebirthEstimate);
	Tests_Run("Rebirth_Plan (#4587)", Test_RebirthPlan);
	Tests_Run("MultiKill_Add (#348)", Test_MultiKill);
	Tests_Run("level text (include/titan/level.inc)", Test_LevelText);
	Tests_Run("Boosts_Label", Test_BoostLabel);
	Tests_Run("Boosts_RoundLeft", Test_RoundLeft);
	Tests_Run("Boosts_TierFor", Test_TierFor);
	Tests_Run("supercharge after a server switch (#319)", Test_SuperchargeCarried);
	Tests_Run("Boosts_MvMPct", Test_MvMPct);
	Tests_Run("Breakthroughs_Find", Test_BreakthroughFind);
	Tests_Run("Breakthroughs_Describe", Test_BreakthroughDescribe);
	Tests_Run("Display_RarityColor", Test_RarityColor);
	Tests_Run("Display_Xp", Test_DisplayXp);
	Tests_Run("Display_Progression", Test_Progression);
	Tests_Run("Titan_FormatBalance", Test_FormatBalance);
	Tests_Run("Titan_StringToIntClamped", Test_StringToIntClamped);
	Tests_Run("Titan_FormatDigits (#2016)", Test_FormatDigits);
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

void Test_MissionXpPaid()
{
	AssertEq("limit not reached", Economy_MissionXpPaid(2000000, 16000000, 2000, 1000), 2000000);
	AssertEq("the last whole one", Economy_MissionXpPaid(2000000, 2000000, 2000, 1000), 2000000);
	AssertEq("half is left (a Fast mode mission before)", Economy_MissionXpPaid(2000000, 1000000, 2000, 1000), 1000000);
	AssertEq("the 9th mission of the day", Economy_MissionXpPaid(2000000, 0, 2000, 1000), 0);
	AssertEq("a new day", Economy_MissionXpPaid(2000000, 0, 2000, 2000), 2000000);
	AssertEq("no limit from the server", Economy_MissionXpPaid(2000000, 0, 0, 1000), 2000000);

	char note[48];
	Economy_MissionXpNote(2000000, 2000000, note, sizeof(note));
	AssertStrEq("paid in full: no note", note, "");
	Economy_MissionXpNote(2000000, 1000000, note, sizeof(note));
	AssertStrEq("paid in part", note, " (last mission XP for today)");
	Economy_MissionXpNote(2000000, 0, note, sizeof(note));
	AssertStrEq("the 9th mission of the day", note, " (today's mission XP is used up)");
}

void Test_NobodyBeaten()
{
	AssertFalse("a normal win", Economy_NobodyBeaten(6, 6, false));
	AssertTrue("an empty enemy team", Economy_NobodyBeaten(0, 6, false));
	AssertFalse("the last human was infected", Economy_NobodyBeaten(0, 12, true));
	AssertFalse("the humans held out", Economy_NobodyBeaten(9, 3, true));
	AssertTrue("alone in a zombie mode", Economy_NobodyBeaten(0, 1, true));
}

void Test_RebirthEstimate()
{
	AssertEq("no rebirth", Economy_RebirthEstimate(10000, 100), 0);
	AssertEq("1.5x adds half", Economy_RebirthEstimate(10000, 150), 5000);
	AssertEq("2.5x", Economy_RebirthEstimate(1000, 250), 1500);
	AssertEq("nothing earned", Economy_RebirthEstimate(0, 300), 0);
	AssertEq("rounds down", Economy_RebirthEstimate(325, 150), 162);
}

void Test_RebirthPlan()
{
	AssertEq("XP of level 1", TitanLevel_XpOf(1), 0);
	AssertEq("XP of level 25", TitanLevel_XpOf(25), 25000);
	AssertEq("XP of level 150", TitanLevel_XpOf(150), 2525000);
	AssertEq("XP of level 10,000", TitanLevel_XpOf(10000), 199525000);
	AssertEq("XP of level 10,001", TitanLevel_XpOf(10001), 199565000);

	int left;
	int xp = TitanLevel_XpOf(1200);
	AssertEq("level 149 pays for none", Rebirth_Plan(0, 2524999, 0, left), 0);
	AssertEq("and uses nothing", left, 2524999);
	AssertEq("level 1200 pays for four", Rebirth_Plan(0, xp, 0, left), 4);
	AssertEq("level after four", TitanLevel_FromXp(left), 245);
	AssertEq("one of them", Rebirth_Plan(0, xp, 1, left), 1);
	AssertEq("level after one", TitanLevel_FromXp(left), 1073);
	AssertEq("three of them", Rebirth_Plan(0, xp, 3, left), 3);
	AssertEq("XP three use", xp - left, 12075000);
	AssertEq("never more than the XP pays for", Rebirth_Plan(0, xp, 9, left), 4);
	AssertEq("from the fifth on level 450", Rebirth_Plan(9, 17050005, 0, left), 2);

	char text[64];
	Rebirth_NewBadges(0, 4, text, sizeof(text));
	AssertStrEq("badges of four", text, "R1, R2, R3, R4");
	Rebirth_NewBadges(4, 12, text, sizeof(text));
	AssertStrEq("badges on the way to twelve", text, "R5, R10");
	Rebirth_NewBadges(5, 9, text, sizeof(text));
	AssertStrEq("no badge", text, "");
}

void Test_MultiKill()
{
	MultiKill streak;
	AssertEq("first kill", MultiKill_Add(streak, 11, 100.0), 1);
	AssertEq("same victim again", MultiKill_Add(streak, 11, 101.0), 0);
	AssertEq("double, at the end of the window", MultiKill_Add(streak, 12, 104.0), 2);
	AssertEq("an earlier victim again", MultiKill_Add(streak, 11, 105.0), 0);
	AssertEq("triple", MultiKill_Add(streak, 13, 107.0), 3);
	AssertEq("quad, in the same moment", MultiKill_Add(streak, 14, 107.0), 4);
	AssertEq("nothing after a quad", MultiKill_Add(streak, 15, 108.0), 0);
	AssertEq("a new one after the window", MultiKill_Add(streak, 11, 111.5), 1);
	AssertEq("a repeat kill does not keep it running", MultiKill_Add(streak, 11, 114.0), 0);
	AssertEq("too late for a double", MultiKill_Add(streak, 12, 116.0), 1);
	AssertEq("the clock starts over with the map", MultiKill_Add(streak, 13, 5.0), 1);
}

void Test_LevelText()
{
	char text[TITAN_LEVEL_TEXT];
	TitanLevel_Format(12, text, sizeof(text));
	AssertStrEq("the bare level", text, "12");
	TitanLevel_Format(1234, text, sizeof(text));
	AssertStrEq("grouped", text, "1,234");
	TitanLevel_Format(1234, text, sizeof(text), false);
	AssertStrEq("ungrouped", text, "1234");
	TitanLevel_FormatChat(12, "FFFFFF", text, sizeof(text));
	AssertStrEq("chat", text, "12");
	TitanLevel_Format(12, text, sizeof(text), _, 7);
	AssertStrEq("season level", text, "12 · Season Lvl 7");
	TitanLevel_Format(1234, text, sizeof(text), false, 1234);
	AssertStrEq("ungrouped with a season level", text, "1234 · Season Lvl 1,234");
	TitanLevel_FormatChat(12, "FFFFFF", text, sizeof(text), _, 3);
	AssertStrEq("chat season level in Tin", text, "12 · \x07A7B0B7Season Lvl 3\x07FFFFFF");
	TitanLevel_FormatChat(12, "CCCCCC", text, sizeof(text), _, 52);
	AssertStrEq("chat Australium season level", text, "12 · \x07FFB857Season Lvl 52\x07CCCCCC");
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
	AssertEq("last level at 20,000 XP", TitanLevel_FromXp(199524999), 9999);
	AssertEq("first level at 40,000 XP", TitanLevel_FromXp(199525000), 10000);
	AssertEq("level 10,001", TitanLevel_FromXp(199565000), 10001);
	AssertEq("level 12,501", TitanLevel_FromXp(299585000), 12501);
	AssertEq("level 15,001", TitanLevel_FromXp(449605000), 15001);
	AssertEq("level 17,501", TitanLevel_FromXp(649625000), 17501);
	AssertEq("level 20,001", TitanLevel_FromXp(899725000), 20001);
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

void Test_RoundLeft()
{
	AssertEq("a full week stays", Boosts_RoundLeft(604800), 604800);
	AssertEq("a day or more: whole hours", Boosts_RoundLeft(604799), 601200);
	AssertEq("under a day: whole minutes", Boosts_RoundLeft(18779), 18720);
	AssertEq("the last minute keeps its seconds", Boosts_RoundLeft(42), 42);
	AssertEq("over", Boosts_RoundLeft(0), 0);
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

void Test_SuperchargeCarried()
{
	int tiers[6] = { 1800, 3600, 7200, 10800, 14400, 21600 };
	AssertEq("nothing carried", Boosts_TierFor(TitanSupercharge_Seconds(60.0, 0), tiers, sizeof(tiers)), -1);
	AssertEq("two hours carried", Boosts_TierFor(TitanSupercharge_Seconds(60.0, 7200), tiers, sizeof(tiers)), 2);
	AssertEq("both parts add up", Boosts_TierFor(TitanSupercharge_Seconds(900.0, 900), tiers, sizeof(tiers)), 0);
	AssertEq("never below the connection time", Boosts_TierFor(TitanSupercharge_Seconds(1800.0, -5), tiers, sizeof(tiers)), 0);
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
	Display_RarityColor("Iconic", color, sizeof(color));
	AssertStrEq("Iconic (#299)", color, "FF4F9A");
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

// #150: ids as in BREAKTHROUGHS of @hype/game-contract.
void Test_BreakthroughFind()
{
	AssertEq("first", Breakthroughs_Find("lastSurvivor"), Breakthrough_LastSurvivor);
	AssertEq("last", Breakthroughs_Find("phantomSiege"), Breakthrough_PhantomSiege);
	AssertEq("unknown", Breakthroughs_Find("nope"), -1);
	AssertEq("kills in one life", g_iBreakthroughGoals[Breakthrough_GalacticDestroyer], 10);
	AssertEq("robots in one life", g_iBreakthroughMvmGoals[Breakthrough_GalacticDestroyer], 100);
}

void Test_BreakthroughDescribe()
{
	char text[64];
	Breakthroughs_Describe(Breakthrough_LastSurvivor, 1800, false, text, sizeof(text));
	AssertStrEq("time", text, "30 minutes on the server");
	Breakthroughs_Describe(Breakthrough_GalacticDestroyer, 10, false, text, sizeof(text));
	AssertStrEq("kills", text, "10 kills in one life");
	Breakthroughs_Describe(Breakthrough_Mastermind, 50, true, text, sizeof(text));
	AssertStrEq("assists", text, "50 assists in one life");
	Breakthroughs_Describe(Breakthrough_MasterOfPrecision, 30000, true, text, sizeof(text));
	AssertStrEq("damage", text, "30,000 damage in one life");
	Breakthroughs_Describe(Breakthrough_PhantomSiege, 3, false, text, sizeof(text));
	AssertStrEq("rounds", text, "3 rounds won in a row");
	Breakthroughs_Describe(Breakthrough_PhantomSiege, 3, true, text, sizeof(text));
	AssertStrEq("waves", text, "3 waves won in a row");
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

void CheckDigits(const char[] digits, const char[] want)
{
	char out[32];
	Titan_FormatDigits(digits, out, sizeof(out));
	AssertStrEq(digits, out, want);
}

void Test_FormatDigits()
{
	CheckDigits("0", "0");
	CheckDigits("999", "999");
	CheckDigits("1002348", "1,002,348");
	CheckDigits("2147483648", "2,147,483,648");
	CheckDigits("123456789012", "123,456,789,012");
	CheckDigits("-123", "-123");
	CheckDigits("-123456", "-123,456");
	char out[32];
	Titan_FormatNumber(-1234567, out, sizeof(out));
	AssertStrEq("a number below zero", out, "-1,234,567");
	Titan_FormatNumber(cellmin, out, sizeof(out));
	AssertStrEq("the lowest number", out, "-2,147,483,648");
	Titan_FormatNumber(12345, out, sizeof(out), ' ');
	AssertStrEq("another separator", out, "12 345");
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
