// Tests of the line that thanks the boosters of a server (titan-chat/boosters-pure.sp, #6311):
// whole names only, and how many are left out. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-chat/boosters-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-chat boosters",
	author = "Titan",
	description = "SourceMod tests of titan-chat/boosters-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-chat-boosters");
	Tests_Run("names", Test_Names);
	Tests_End();
}

static void Check(const char[] what, int count, int max, const char[] want)
{
	static const char all[][] = { "Anna", "Ben", "Cat", "Dan" };
	ArrayList names = new ArrayList(ByteCountToCells(MAX_NAME_LENGTH));
	for (int i = 0; i < count; i++)
	{
		names.PushString(all[i]);
	}
	char line[128];
	Boosters_Names(names, count, max, line, sizeof(line));
	delete names;
	AssertStrEq(what, line, want);
}

void Test_Names()
{
	Check("nobody", 0, 100, "");
	Check("one", 1, 100, "Anna");
	Check("two", 2, 100, "Anna and Ben");
	Check("four", 4, 100, "Anna, Ben, Cat and Dan");
	Check("two fit", 4, 12, "Anna, Ben and 2 more");
	Check("one fits", 2, 8, "Anna and 1 more");
	Check("no room for a whole name", 2, 3, "");
}
