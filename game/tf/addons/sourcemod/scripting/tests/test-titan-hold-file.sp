// Tests of punishments that outlive a plugin update (include/titan/common/hold-file.inc). Run by
// `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/common/hold-file>

#include "harness.sp"

public Plugin myinfo =
{
	name = "Titan tests: hold file",
	author = "Titan",
	description = "SourceMod tests of titan/common/hold-file.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

#define LIST "test"

public void OnPluginStart()
{
	Tests_Begin("titan-hold-file");
	Tests_Run("an entry comes back", Test_Back);
	Tests_Run("one cell", Test_One);
	Tests_Run("one that ended does not", Test_Ended);
	Tests_Run("an empty list", Test_Empty);
	Tests_End();
}

/** What the plugin has after it was loaded anew. */
static StringMap Again(StringMap holds, int cells, int end)
{
	HoldFile_Save(holds, LIST, cells, end);
	delete holds;
	StringMap back = new StringMap();
	HoldFile_Load(back, LIST, cells, end);
	return back;
}

void Test_Back()
{
	int hold[4], back[4];
	hold[0] = 1;
	hold[1] = GetTime() + 600;
	hold[2] = GetTime() - 5;
	StringMap holds = new StringMap();
	holds.SetArray("0:76561190000000000", hold, sizeof(hold));
	hold[0] = 0;
	holds.SetArray("1:76561190000000000", hold, sizeof(hold));
	holds = Again(holds, 4, 1);
	AssertEq("both", holds.Size, 2);
	AssertTrue("the first", holds.GetArray("0:76561190000000000", back, sizeof(back)));
	AssertEq("its first cell", back[0], 1);
	AssertEq("its end", back[1], hold[1]);
	AssertEq("its third cell", back[2], hold[2]);
	AssertEq("its last cell", back[3], 0);
	AssertTrue("the second", holds.GetArray("1:76561190000000000", back, sizeof(back)));
	AssertEq("not the first's cell", back[0], 0);
	delete holds;
}

void Test_One()
{
	int until[1], back[1];
	until[0] = GetTime() + 1200;
	StringMap holds = new StringMap();
	holds.SetArray("STEAM_0:1:1", until, sizeof(until));
	holds = Again(holds, 1, 0);
	AssertTrue("there", holds.GetArray("STEAM_0:1:1", back, sizeof(back)));
	AssertEq("its end", back[0], until[0]);
	delete holds;
}

void Test_Ended()
{
	int hold[2];
	hold[1] = GetTime() - 1;
	StringMap holds = new StringMap();
	holds.SetArray("1", hold, sizeof(hold));
	hold[1] = GetTime() + 600;
	holds.SetArray("2", hold, sizeof(hold));
	holds = Again(holds, 2, 1);
	AssertEq("one left", holds.Size, 1);
	AssertTrue("the one that runs", holds.GetArray("2", hold, sizeof(hold)));
	delete holds;
}

void Test_Empty()
{
	StringMap holds = Again(new StringMap(), 2, 1);
	AssertEq("nobody", holds.Size, 0);
	delete holds;
}
