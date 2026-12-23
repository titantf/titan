// Tests of the tip rotation's rules (titan-chat/tips-pure.sp, #1600): two of three turns on an MvM
// server are for MvM tips, which tips are about MvM, and when two entries are the same tip.
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-chat/tips-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-chat tips",
	author = "Titan",
	description = "SourceMod tests of titan-chat/tips-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-chat-tips");
	Tests_Run("turns", Test_Turns);
	Tests_Run("tags", Test_Tags);
	Tests_Run("MvM tips", Test_IsMvm);
	Tests_Run("the same tip", Test_Same);
	Tests_End();
}

void Test_Turns()
{
	int mvm = 0;
	for (int turn = 0; turn < 30; turn++)
	{
		mvm += TipsPure_MvmTurn(turn) ? 1 : 0;
	}
	AssertTrue("two of three", mvm == 20);
	AssertTrue("the first turn", TipsPure_MvmTurn(0));
	AssertFalse("the third turn", TipsPure_MvmTurn(2));
}

void Test_Tags()
{
	char tag[64];
	int pos = 0;
	char entry[] = "{{MVM}}{{cmd:sm_times}}Type `/times`.";
	AssertTrue("first tag", TipsPure_NextTag(entry, pos, tag, sizeof(tag)));
	AssertStrEq("its text", tag, "MVM");
	AssertTrue("second tag", TipsPure_NextTag(entry, pos, tag, sizeof(tag)));
	AssertStrEq("its text", tag, "cmd:sm_times");
	AssertFalse("no third tag", TipsPure_NextTag(entry, pos, tag, sizeof(tag)));
	AssertStrEq("the tip", entry[pos], "Type `/times`.");
}

void Test_IsMvm()
{
	AssertTrue("MVM", TipsPure_IsMvm("{{MVM}}A tip"));
	AssertTrue("NORM", TipsPure_IsMvm("{{NORM}}{{cmd:sm_spot}}A tip"));
	AssertTrue("MA after a condition", TipsPure_IsMvm("{{cmd:sm_chaos}}{{MA}}A tip"));
	AssertFalse("a condition only", TipsPure_IsMvm("{{cmd:sm_raids}}A tip"));
	AssertFalse("another mode", TipsPure_IsMvm("{{REG}}{{MINI}}A tip"));
	AssertFalse("no tag", TipsPure_IsMvm("MVM is fun"));
	AssertFalse("a special entry", TipsPure_IsMvm("%ARCADE%"));
}

void Test_Same()
{
	AssertTrue("other tags", TipsPure_Same("{{MA}}Get the launcher", "Get the launcher"));
	AssertFalse("another tip", TipsPure_Same("{{MA}}Get the launcher", "{{MA}}Type `/ma`"));
}
