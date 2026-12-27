// Tests of the private messages in game (#1967), the half without game calls:
// which typed lines are private (include/titan/common/private-line.inc) and who
// and what the text after `!dm` means (titan-chat/dm-pure.sp).
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/private-line>

#include "harness.sp"
#include "../titan-chat/dm-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-chat private messages",
	author = "Titan",
	description = "SourceMod tests of titan-chat/dm-pure.sp and private-line.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-chat-private");
	Tests_Run("Titan_PrivateWord", Test_Words);
	Tests_Run("Titan_ParsePrivateLine: commands", Test_Commands);
	Tests_Run("Titan_ParsePrivateLine: slips", Test_Slips);
	Tests_Run("Titan_IsPrivateLine: ordinary lines", Test_Ordinary);
	Tests_Run("Dm_Fit", Test_Fit);
	Tests_Run("Dm_AfterName", Test_AfterName);
	Tests_Run("Dm_QuotedName", Test_QuotedName);
	Tests_Run("Dm_FirstWords", Test_FirstWords);
	Tests_Run("Dm_NeverLeft", Test_NeverLeft);
	Tests_End();
}

void Test_Words()
{
	static const char write[][] = { "dm", "DM", "pm", "msg", "w", "whisper", "tell", "sm_dm" };
	for (int i = 0; i < sizeof(write); i++)
	{
		AssertEq(write[i], Titan_PrivateWord(write[i]), 1);
	}
	static const char answer[][] = { "r", "R", "reply", "sm_r" };
	for (int i = 0; i < sizeof(answer); i++)
	{
		AssertEq(answer[i], Titan_PrivateWord(answer[i]), 2);
	}
	AssertEq("pc", Titan_PrivateWord("pc"), 3);
	AssertEq("sm_pc", Titan_PrivateWord("sm_pc"), 3);
	AssertEq("rtv", Titan_PrivateWord("rtv"), 0);
	AssertEq("pcolor", Titan_PrivateWord("pcolor"), 0);
	AssertTrue("!pcc", Titan_IsPartySlip("pcc"));
	AssertTrue("!ppc", Titan_IsPartySlip("ppc"));
	AssertFalse("!dmm", Titan_IsPartySlip("dmm"));
	AssertEq("report", Titan_PrivateWord("report"), 0);
	AssertEq("no word", Titan_PrivateWord(""), 0);
}

void Test_Commands()
{
	static const char lines[][] = { "!dm Bob hi", "/dm Bob hi", "!dm", "/r hi", "!DM Bob hi", "!pm Bob hi", "!msg Bob hi", "\"!dm Bob hi\"", "  !w Bob hi", "!pc hi", "/pc hi", "!pc", "!PC hi" };
	char word[PRIVATE_WORD_LEN];
	int rest;
	for (int i = 0; i < sizeof(lines); i++)
	{
		AssertEq(lines[i], Titan_ParsePrivateLine(lines[i], word, rest), PrivateLine_Command);
	}
	Titan_ParsePrivateLine("!dm Bob hi", word, rest);
	AssertStrEq("the word", word, "dm");
	AssertEq("where the name starts", rest, 3);
}

void Test_Slips()
{
	static const char lines[][] =
	{
		"! dm Bob hi", "!!dm Bob hi", "!/dm Bob hi", "! r hi", "!.dm Bob hi", ".dm Bob hi", ",dm Bob hi", "1dm Bob hi", "\\dm Bob hi",
		"!dmm Bob hi", "!ddm Bob hi", "!md Bob hi", "!dmBob hi", "/pmBob hi", "!dm, Bob hi", "!rr hi", "!rply hi", "! pc hi", ".pc hi", "!pchi", "!pcc hi", "!ppc hi", "!pc, hi", "\xEF\xBC\x81dm Bob hi", ".r hi"
	};
	char word[PRIVATE_WORD_LEN];
	int rest;
	for (int i = 0; i < sizeof(lines); i++)
	{
		AssertEq(lines[i], Titan_ParsePrivateLine(lines[i], word, rest), PrivateLine_Typo);
		AssertTrue(lines[i], Titan_IsPrivateLine(lines[i]));
	}
}

void Test_Ordinary()
{
	static const char lines[][] =
	{
		"", "hi", "!", "!rtv", "/report the map is broken", "!shop", "dm me", "msg me later", "1pm works", "1w to go", "...", "?!", "gg !dm",
		"r u there", "!roll", "!trail", "!motd", "!mvmc", "!weather",
		"!pcolor FF69B4", "!pcolour", "pc is broken", "1pc left"
	};
	for (int i = 0; i < sizeof(lines); i++)
	{
		AssertFalse(lines[i], Titan_IsPrivateLine(lines[i]));
	}
}

void Test_Fit()
{
	AssertEq("whole name", Dm_Fit("Joe Hill", "joe hill"), DmFit_Whole);
	AssertEq("start of the name", Dm_Fit("Joe Hill", "joe"), DmFit_Word);
	AssertEq("start of a later word", Dm_Fit("Joe Hill", "hil"), DmFit_Word);
	AssertEq("after a tag", Dm_Fit("[TF]Joe", "joe"), DmFit_Word);
	AssertEq("inside a word", Dm_Fit("Banjoe", "joe"), DmFit_Inside);
	AssertEq("a word start wins over inside", Dm_Fit("Banjoe Joe", "joe"), DmFit_Word);
	AssertEq("not there", Dm_Fit("Joe", "bob"), DmFit_None);
	AssertEq("no name", Dm_Fit("", "bob"), DmFit_None);
	AssertEq("no part", Dm_Fit("Joe", ""), DmFit_None);
	AssertEq("has to end a word: joe hi", Dm_Fit("Joe Hill", "joe hi", true), DmFit_None);
	AssertEq("ends a word: big joe", Dm_Fit("Big Joe 2", "big joe", true), DmFit_Word);
}

void Test_AfterName()
{
	AssertEq("message after a name with a space", Dm_AfterName("big joe  hi", "Big Joe"), 9);
	AssertEq("only the name", Dm_AfterName("Joe", "Joe"), 3);
	AssertEq("longer word", Dm_AfterName("joey hi", "Joe"), -1);
	AssertEq("no name", Dm_AfterName("joe hi", ""), -1);
	AssertEq("spaces", Dm_SkipSpaces("a   b", 1), 4);
}

void Test_QuotedName()
{
	char name[DM_NAME_LEN];
	AssertEq("message", Dm_QuotedName("\"Big Joe\" hi there", name, sizeof(name)), 10);
	AssertStrEq("name", name, "Big Joe");
	AssertEq("single quotes", Dm_QuotedName("'Big Joe' hi", name, sizeof(name)), 10);
	AssertEq("name only", Dm_QuotedName("\"Big Joe\"", name, sizeof(name)), 9);
	AssertEq("apostrophe in the name", Dm_QuotedName("'Joe's bar' hi", name, sizeof(name)), 12);
	AssertStrEq("name with an apostrophe", name, "Joe's bar");
	AssertEq("not closed", Dm_QuotedName("\"Big Joe hi", name, sizeof(name)), -1);
	AssertEq("empty", Dm_QuotedName("\"\" hi", name, sizeof(name)), -1);
	AssertEq("no quotes", Dm_QuotedName("Joe hi", name, sizeof(name)), -1);
}

void Test_FirstWords()
{
	char name[DM_NAME_LEN];
	AssertEq("one word", Dm_FirstWords("big joe hi", 1, name, sizeof(name)), 4);
	AssertStrEq("first word", name, "big");
	AssertEq("two words", Dm_FirstWords("big joe hi", 2, name, sizeof(name)), 8);
	AssertStrEq("both words", name, "big joe");
	AssertEq("the last word", Dm_FirstWords("joe", 1, name, sizeof(name)), 3);
	AssertEq("too few", Dm_FirstWords("joe", 2, name, sizeof(name)), -1);
	char small[4];
	Dm_FirstWords("abcdefgh hi", 1, small, sizeof(small));
	AssertStrEq("cut to the buffer", small, "abc");
}

void Test_NeverLeft()
{
	AssertTrue("offline", Dm_NeverLeft(0, "offline"));
	AssertTrue("no connection", Dm_NeverLeft(0, "Failed to connect to titan.tf port 443"));
	AssertFalse("timed out: it may be stored", Dm_NeverLeft(0, "Operation timed out"));
	AssertFalse("an answer", Dm_NeverLeft(500, ""));
}
