// Tests of when an AFK player is offered a busier server (titan-hop/afk_pure.sp, #181)
// of the rules of Auto seed (titan-hop/auto_seed_pure.sp, #1691), and of the player names on the
// "Join this server?" screen (titan-hop/roster_pure.sp, #1978), and of the slots kept for Titan+
// (titan-hop/slots_pure.sp, #4819).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/string>

#include "harness.sp"
#include "../titan-hop/afk_pure.sp"
#include "../titan-hop/auto_seed_pure.sp"
#include "../titan-hop/roster_pure.sp"
#include "../titan-hop/slots_pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-hop",
	author = "Titan",
	description = "SourceMod tests of the pure files of titan-hop",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-hop");
	Tests_Run("AfkOffer_IsQuiet", Test_IsQuiet);
	Tests_Run("AfkOffer_IsBusier", Test_IsBusier);
	Tests_Run("AutoSeed_AskIn", Test_AskIn);
	Tests_Run("AutoSeed_IsRunning", Test_IsRunning);
	Tests_Run("AutoSeed_ParseWord", Test_ParseWord);
	Tests_Run("AutoSeed_NextRegion", Test_NextRegion);
	Tests_Run("Roster_LineText", Test_RosterLine);
	Tests_Run("Roster_RestText", Test_RosterRest);
	Tests_Run("Roster_Page", Test_RosterPage);
	Tests_Run("Roster_Page: bytes", Test_RosterBytes);
	Tests_Run("Roster_MayDraw", Test_RosterMayDraw);
	Tests_Run("Slots_Open", Test_SlotsOpen);
	Tests_Run("Slots_OnlyPlus", Test_SlotsOnlyPlus);
	Tests_End();
}

void Test_SlotsOpen()
{
	AssertTrue("one of two is kept", Slots_Open(2, 1) == 1);
	AssertTrue("the last one is kept", Slots_Open(1, 1) == 0);
	AssertTrue("a member left with one slot free", Slots_Open(1, 2) == 0);
	AssertTrue("none kept, or an older website", Slots_Open(3, 0) == 3);
}

void Test_SlotsOnlyPlus()
{
	AssertTrue("MvM, 9 of 10, the last one is kept", Slots_OnlyPlus(1, 1));
	AssertTrue("32 slots, 31 on, two are kept", Slots_OnlyPlus(1, 2));
	AssertFalse("one more is open", Slots_OnlyPlus(2, 1));
	AssertFalse("a full server is full, not kept", Slots_OnlyPlus(0, 1));
	AssertFalse("none kept", Slots_OnlyPlus(1, 0));
}

void Test_IsQuiet()
{
	AssertTrue("nobody but AFK players", AfkOffer_IsQuiet(0, 3));
	AssertTrue("at the limit", AfkOffer_IsQuiet(3, 3));
	AssertFalse("over the limit", AfkOffer_IsQuiet(4, 3));
	AssertFalse("offers off for the server", AfkOffer_IsQuiet(0, -1));
}

void Test_IsBusier()
{
	AssertFalse("three players are no crowd", AfkOffer_IsBusier(3, 0));
	AssertTrue("four against an empty server", AfkOffer_IsBusier(4, 0));
	AssertFalse("five against three", AfkOffer_IsBusier(5, 3));
	AssertTrue("six against three", AfkOffer_IsBusier(6, 3));
}

void Test_AskIn()
{
	AssertTrue("not more than once a minute", AutoSeed_AskIn(0) == 60);
	AssertTrue("the website's time", AutoSeed_AskIn(120) == 120);
	AssertTrue("often enough to keep the boost", AutoSeed_AskIn(3600) == 300);
}

void Test_IsRunning()
{
	AssertTrue("a wave", AutoSeed_IsRunning(true, true, false, false, false));
	AssertFalse("between waves", AutoSeed_IsRunning(true, false, false, false, false));
	AssertTrue("a round", AutoSeed_IsRunning(false, true, false, false, false));
	AssertTrue("sudden death", AutoSeed_IsRunning(false, false, true, false, false));
	AssertFalse("setup time", AutoSeed_IsRunning(false, true, false, false, true));
	AssertFalse("waiting for players", AutoSeed_IsRunning(false, true, false, true, false));
	AssertFalse("the round is over", AutoSeed_IsRunning(false, false, false, false, false));
}

void Test_ParseWord()
{
	bool on;
	AssertTrue("on is a word", AutoSeed_ParseWord("On", on));
	AssertTrue("and switches it on", on);
	AssertTrue("off is a word", AutoSeed_ParseWord("off", on));
	AssertFalse("and switches it off", on);
	AssertTrue("0 too", AutoSeed_ParseWord("0", on));
	AssertFalse("off again", on);
	AssertFalse("another word", AutoSeed_ParseWord("maybe", on));
}

void Test_NextRegion()
{
	char code[8];
	int pos = 0;
	AssertTrue("first", AutoSeed_NextRegion(";HK;SEA;", pos, code, sizeof(code)));
	AssertStrEq("its code", code, "HK");
	AssertTrue("second", AutoSeed_NextRegion(";HK;SEA;", pos, code, sizeof(code)));
	AssertStrEq("its code", code, "SEA");
	AssertFalse("no third", AutoSeed_NextRegion(";HK;SEA;", pos, code, sizeof(code)));
	pos = 0;
	AssertFalse("place not known", AutoSeed_NextRegion(";", pos, code, sizeof(code)));
}

/** One player's line, with the name as the website gave it. */
void RosterLine(const char[] text, int level, bool away, char[] out, int maxlen)
{
	char name[96];
	strcopy(name, sizeof(name), text);
	Roster_LineText(name, sizeof(name), level, away, out, maxlen);
}

void Test_RosterLine()
{
	char line[ROSTER_LINE_LEN];
	RosterLine("Heavy", 45, false, line, sizeof(line));
	AssertStrEq("name and level", line, "Heavy · Level 45");
	RosterLine("Heavy", 45, true, line, sizeof(line));
	AssertStrEq("an AFK player", line, "Heavy · Level 45 (away)");
	RosterLine("abcdefghijklmnopqrstuvwxyz", 1, false, line, sizeof(line));
	AssertStrEq("a long name", line, "abcdefghijklmnopqr... · Level 1");
	RosterLine("", 7, false, line, sizeof(line));
	AssertStrEq("no name left", line, "Unnamed · Level 7");
}

void Test_RosterRest()
{
	char line[ROSTER_LINE_LEN];
	Roster_RestText(0, 0, line, sizeof(line));
	AssertStrEq("an empty server, or bots only", line, "Nobody is playing right now.");
	Roster_RestText(5, 5, line, sizeof(line));
	AssertStrEq("everybody is named", line, "");
	Roster_RestText(5, 3, line, sizeof(line));
	AssertStrEq("two the website does not list", line, "and 2 more");
	Roster_RestText(4, 5, line, sizeof(line));
	AssertStrEq("one just left", line, "");
}

/** Every line is on exactly one page: true when the pages go through all `count` lines in order. */
bool RosterCovers(const int[] bytes, int count, int firstBytes, int nextBytes)
{
	int next = 0, start, end;
	int pages = Roster_Pages(bytes, count, firstBytes, nextBytes);
	for (int page = 0; page < pages; page++)
	{
		if (!Roster_Page(bytes, count, page, firstBytes, nextBytes, start, end) || start != next)
		{
			return false;
		}
		next = end;
	}
	return next == count;
}

void Test_RosterPage()
{
	int bytes[32], start, end;
	for (int i = 0; i < sizeof(bytes); i++)
	{
		bytes[i] = 20;
	}
	AssertFalse("no lines", Roster_Page(bytes, 0, 0, 200, 400, start, end));
	AssertTrue("still one page", Roster_Pages(bytes, 0, 200, 400) == 1);
	AssertTrue("a few lines", Roster_Page(bytes, 6, 0, 200, 400, start, end));
	AssertTrue("all of them", start == 0 && end == 6);
	AssertTrue("on one page", Roster_Pages(bytes, 6, 200, 400) == 1);
	AssertTrue("a full server", Roster_Pages(bytes, 32, 200, 400) == 4);
	AssertTrue("its second page", Roster_Page(bytes, 32, 1, 200, 400, start, end));
	AssertTrue("starts after the first", start == 6 && end == 16);
	AssertTrue("every line once", RosterCovers(bytes, 32, 200, 400));
	AssertFalse("no fifth page", Roster_Page(bytes, 32, 4, 200, 400, start, end));
}

void Test_RosterBytes()
{
	int bytes[32], start, end;
	for (int i = 0; i < sizeof(bytes); i++)
	{
		bytes[i] = 99;
	}
	AssertTrue("the longest names", Roster_Page(bytes, 32, 0, 200, 399, start, end));
	AssertTrue("only two fit", end == 2);
	AssertTrue("page two", Roster_Page(bytes, 32, 1, 200, 399, start, end));
	AssertTrue("three fit, the fourth is a byte too long", start == 2 && end == 5);
	AssertTrue("every line once", RosterCovers(bytes, 32, 200, 399));
	AssertTrue("no room at all", Roster_Page(bytes, 32, 0, -5, -5, start, end));
	AssertTrue("still one line a page", end == 1 && RosterCovers(bytes, 32, -5, -5));
}

void Test_RosterMayDraw()
{
	AssertTrue("the screen still waits", Roster_MayDraw(true, true, "aa", "aa"));
	AssertFalse("the player closed it", Roster_MayDraw(false, true, "aa", "aa"));
	AssertFalse("another menu is in front", Roster_MayDraw(true, false, "aa", "aa"));
	AssertFalse("another server by now", Roster_MayDraw(true, true, "bb", "aa"));
	AssertFalse("an answer without a server", Roster_MayDraw(true, true, "", ""));
}
