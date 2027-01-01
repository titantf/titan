// Tests of the contract summary at round end (titan-challenges/summary-pure.sp), #347, and of its
// colours and layout (include/titan/common/contract-chat.inc), #6841.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <ripext>
#undef REQUIRE_PLUGIN
#include <titan/api>
#define REQUIRE_PLUGIN
#include <titan/common/number>
#include <titan/common/utf8>
#include <titan/common/contract-hint>
#include <titan/common/contract-chat>

#include "harness.sp"
#include "../titan-challenges/summary-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: round summary",
	author = "Titan",
	description = "SourceMod tests of the contract summary at round end",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-round-summary");
	Tests_Run("Summary_Merge", Test_Merge);
	Tests_Run("Summary_Sort", Test_Sort);
	Tests_Run("Summary_Shown", Test_Shown);
	Tests_Run("one kind", Test_OneKind);
	Tests_Run("mixed kinds", Test_Mixed);
	Tests_Run("a finished contract", Test_Finished);
	Tests_Run("a long name", Test_LongName);
	Tests_Run("more than fit", Test_More);
	Tests_Run("Titan_ContractChatDone", Test_Done);
	Tests_End();
}

static void Entry(SummaryEntry entry, const char[] id, int gained, int current, int goal)
{
	Summary_Entry(entry, id, "Daily Contract", "Get kills", gained, current, goal);
}

void Test_Merge()
{
	ArrayList totals = new ArrayList(sizeof(SummaryEntry));
	SummaryEntry entry;
	Entry(entry, "a", 2, 5, 10);
	Summary_Merge(totals, entry);
	Entry(entry, "a", 3, 8, 10);
	Summary_Merge(totals, entry);
	Entry(entry, "b", 1, 1, 10);
	Summary_Merge(totals, entry);
	AssertEq("one entry per goal", totals.Length, 2);
	SummaryEntry got;
	totals.GetArray(0, got);
	AssertEq("the sum of the round", got.gained, 5);
	AssertEq("the newest progress", got.current, 8);
	delete totals;
}

void Test_Sort()
{
	ArrayList totals = new ArrayList(sizeof(SummaryEntry));
	SummaryEntry entry;
	Entry(entry, "damage", 500, 500, 100000);
	Summary_Merge(totals, entry);
	Entry(entry, "none", 5, 5, 0);
	Summary_Merge(totals, entry);
	Entry(entry, "kills", 3, 3, 10);
	Summary_Merge(totals, entry);
	Summary_Sort(totals);
	SummaryEntry got;
	totals.GetArray(0, got);
	AssertStrEq("the largest share of a goal first", got.id, "kills");
	totals.GetArray(1, got);
	AssertStrEq("then the smaller one", got.id, "damage");
	totals.GetArray(2, got);
	AssertStrEq("no goal last", got.id, "none");
	delete totals;
}

void Test_Shown()
{
	AssertEq("nothing moved", Summary_Shown(0), 0);
	AssertEq("four fit", Summary_Shown(4), 4);
	AssertEq("five: three and a line for the rest", Summary_Shown(5), 3);
}

#define BLUE "\x074BDEFF"
#define GOLD "\x07E0DA66"
#define GREEN "\x0764E765"
#define WHITE "\x07FFFFFF"

static void Put(ArrayList totals, const char[] label, const char[] name, int gained, int current, int goal)
{
	SummaryEntry entry;
	Summary_Entry(entry, name, label, name, gained, current, goal);
	Summary_Merge(totals, entry);
}

/** The lines of `totals`, one under the other; each must fit one chat message. Deletes `totals`. */
static void Lines(ArrayList totals, bool wave, char[] out, int maxlen)
{
	ArrayList lines = Summary_Lines(totals, wave);
	char line[SUMMARY_LINE];
	out[0] = '\0';
	for (int i = 0; i < lines.Length; i++)
	{
		lines.GetString(i, line, sizeof(line));
		// Titan_PrintPlain puts "\x01" and a colour in front.
		AssertTrue("fits one chat line", strlen(line) + 8 < TITAN_CHAT_PRINT_BYTES);
		Format(out, maxlen, "%s%s%s", out, i > 0 ? "\n" : "", line);
	}
	delete lines;
	delete totals;
}

void Test_OneKind()
{
	char text[1024];
	ArrayList totals = new ArrayList(sizeof(SummaryEntry));
	Put(totals, "Campaign Contract", "Night Shift", 1200, 2400, 120000);
	Put(totals, "Campaign Contract", "Fresh Start", 1, 1, 3);
	Lines(totals, false, text, sizeof(text));
	AssertStrEq("a round", text, BLUE ... "Contract progress this round\n"
		... GOLD ... "Fresh Start  " ... GREEN ... "+1  " ... WHITE ... "(1/3)\n"
		... GOLD ... "Night Shift  " ... GREEN ... "+1,200  " ... WHITE ... "(2,400/120,000)");
	totals = new ArrayList(sizeof(SummaryEntry));
	Put(totals, "Daily Contract", "Get kills", 3, 3, 10);
	Lines(totals, true, text, sizeof(text));
	AssertStrEq("a wave", text, BLUE ... "Contract progress this wave\n"
		... GOLD ... "Get kills  " ... GREEN ... "+3  " ... WHITE ... "(3/10)");
	Lines(new ArrayList(sizeof(SummaryEntry)), false, text, sizeof(text));
	AssertStrEq("nothing moved, nothing told", text, "");
}

void Test_Mixed()
{
	char text[1024];
	ArrayList totals = new ArrayList(sizeof(SummaryEntry));
	Put(totals, "Daily Contract", "Get kills", 5, 5, 10);
	Put(totals, "Market Contract", "Boss Hunter", 4, 4, 10);
	Put(totals, "Daily Contract", "Heal", 3, 3, 10);
	Put(totals, "Side Contract", "Build", 2, 2, 10);
	Lines(totals, false, text, sizeof(text));
	AssertStrEq("each kind once", text, BLUE ... "Contract progress this round\n"
		... "Daily contracts\n"
		... GOLD ... "Get kills  " ... GREEN ... "+5  " ... WHITE ... "(5/10)\n"
		... GOLD ... "Heal  " ... GREEN ... "+3  " ... WHITE ... "(3/10)\n"
		... "Your own contracts\n"
		... GOLD ... "Boss Hunter  " ... GREEN ... "+4  " ... WHITE ... "(4/10)\n"
		... GOLD ... "Build  " ... GREEN ... "+2  " ... WHITE ... "(2/10)");
}

void Test_Finished()
{
	char text[1024];
	ArrayList totals = new ArrayList(sizeof(SummaryEntry));
	Put(totals, "Campaign Contract", "Fresh Start", 1, 3, 3);
	Lines(totals, false, text, sizeof(text));
	AssertStrEq("says so in green", text, BLUE ... "Contract progress this round\n"
		... GOLD ... "Fresh Start  " ... GREEN ... "+1  Complete!");
}

void Test_LongName()
{
	char text[1024];
	ArrayList totals = new ArrayList(sizeof(SummaryEntry));
	Put(totals, "Campaign Contract", "Destroy enemy buildings with a charged shot while a teammate heals you", 1000000, 1000000, 2000000000);
	Lines(totals, false, text, sizeof(text));
	AssertTrue("the name is cut", StrContains(text, "...  " ... GREEN) != -1);
	AssertTrue("the numbers stay", StrContains(text, "+1,000,000  " ... WHITE ... "(1,000,000/2,000,000,000)") != -1);
	AssertEq("the end of the name is gone", StrContains(text, "heals you"), -1);
}

void Test_More()
{
	char text[1024], name[16];
	ArrayList totals = new ArrayList(sizeof(SummaryEntry));
	for (int i = 1; i <= 5; i++)
	{
		FormatEx(name, sizeof(name), "Goal %d", i);
		Put(totals, "Campaign Contract", name, 10 - i, 10 - i, 20);
	}
	Lines(totals, false, text, sizeof(text));
	AssertStrEq("three and the rest", text, BLUE ... "Contract progress this round\n"
		... GOLD ... "Goal 1  " ... GREEN ... "+9  " ... WHITE ... "(9/20)\n"
		... GOLD ... "Goal 2  " ... GREEN ... "+8  " ... WHITE ... "(8/20)\n"
		... GOLD ... "Goal 3  " ... GREEN ... "+7  " ... WHITE ... "(7/20)\n"
		... BLUE ... "And 2 more");
}

void Test_Done()
{
	char text[192];
	Titan_ContractChatDone(text, sizeof(text), "Campaign Contract", "Fresh Start");
	AssertStrEq("the live line", text, GREEN ... "Campaign Contract complete: " ... GOLD ... "Fresh Start" ... WHITE);
}
