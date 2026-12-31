// Tests of titan-server/dropgroup-pure.sp (#1453): which players who go silent are one group, and which stickybombs one pile.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-server/dropgroup-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server drop groups",
	author = "Titan",
	description = "SourceMod tests of titan-server/dropgroup-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server-dropgroup");
	Tests_Run("one or two players", Test_Few);
	Tests_Run("three together", Test_Three);
	Tests_Run("three, but not together", Test_Apart);
	Tests_Run("one group, one line", Test_Once);
	Tests_Run("a second group later", Test_Again);
	Tests_Run("games that crash while they load", Test_Loading);
	Tests_Run("a silent game gives its seat back", Test_GivenUp);
	Tests_Run("piles", Test_Piles);
	Tests_Run("more piles than room", Test_ManyPiles);
	Tests_Run("DropGroup_Append", Test_Append);
	Tests_End();
}

void Test_Few()
{
	float silent[6], noted;
	silent[1] = 100.0;
	AssertTrue("one", DropGroup_Step(silent, sizeof(silent), 100.0, noted) == DropGroup_None);
	silent[4] = 101.0;
	AssertTrue("two", DropGroup_Step(silent, sizeof(silent), 101.0, noted) == DropGroup_None);
	AssertTrue("nothing noted", noted == 0.0);
}

void Test_Three()
{
	float silent[6], noted;
	silent[1] = 100.0;
	silent[2] = 100.0;
	silent[5] = 100.0;
	AssertTrue("in one tick", DropGroup_Step(silent, sizeof(silent), 100.0, noted) == DropGroup_New);
	AssertTrue("noted", noted == 100.0);

	noted = 0.0;
	silent[1] = 95.0;
	silent[2] = 98.0;
	AssertTrue("5 s from first to last", DropGroup_Step(silent, sizeof(silent), 100.0, noted) == DropGroup_New);
	AssertFalse("a player who answers is not in it", DropGroup_Has(silent[3], 100.0));
	AssertTrue("the first is in it", DropGroup_Has(silent[1], 100.0));
}

void Test_Apart()
{
	float silent[6], noted;
	silent[1] = 60.0;
	silent[2] = 94.0;
	silent[3] = 99.0;
	silent[4] = 100.0;
	AssertTrue("only two are close", DropGroup_Step(silent, sizeof(silent), 100.0, noted) == DropGroup_None);
	AssertFalse("silent for 40 s already", DropGroup_Has(silent[1], 100.0));
	silent[2] = 0.0;
	silent[3] = 0.0;
	AssertTrue("the others came back", DropGroup_Step(silent, sizeof(silent), 100.0, noted) == DropGroup_None);
}

void Test_Once()
{
	float silent[8], noted;
	silent[1] = 100.0;
	silent[2] = 100.0;
	silent[3] = 100.0;
	AssertTrue("the third", DropGroup_Step(silent, sizeof(silent), 100.0, noted) == DropGroup_New);
	silent[4] = 101.0;
	AssertTrue("the fourth", DropGroup_Step(silent, sizeof(silent), 101.0, noted) == DropGroup_Same);
	silent[5] = 105.5;
	AssertTrue("the fifth, near the fourth", DropGroup_Step(silent, sizeof(silent), 105.5, noted) == DropGroup_Same);
	silent[6] = 120.0;
	AssertTrue("one more, much later", DropGroup_Step(silent, sizeof(silent), 120.0, noted) == DropGroup_None);
}

void Test_Again()
{
	float silent[8];
	float noted = 100.0;
	silent[1] = 200.0;
	silent[2] = 201.0;
	AssertTrue("two", DropGroup_Step(silent, sizeof(silent), 201.0, noted) == DropGroup_None);
	silent[3] = 202.0;
	AssertTrue("three", DropGroup_Step(silent, sizeof(silent), 202.0, noted) == DropGroup_New);
}

void Test_Loading()
{
	float gone[8], noted, first, last;
	gone[0] = 100.0;
	AssertFalse("one", DropLoading_Step(gone, sizeof(gone), 100.0, noted));
	gone[1] = 112.0;
	AssertFalse("two", DropLoading_Step(gone, sizeof(gone), 112.0, noted));
	gone[2] = 40.0;
	AssertFalse("the third is from a minute before", DropLoading_Step(gone, sizeof(gone), 40.0, noted));
	AssertTrue("nothing noted", noted == 0.0);
	gone[3] = 95.0;
	AssertTrue("three, not in the order of their last packets", DropLoading_Step(gone, sizeof(gone), 95.0, noted));
	AssertTrue("noted", noted == 95.0);
	gone[4] = 90.0;
	AssertFalse("one more of the same group", DropLoading_Step(gone, sizeof(gone), 90.0, noted));
	AssertEq("how many", DropLoading_Together(gone, sizeof(gone), noted, first, last), 4);
	AssertTrue("the first", first == 90.0);
	AssertTrue("the last", last == 112.0);
	AssertFalse("a game that answers is not in it", DropLoading_Has(0.0, 10.0));
	gone[5] = 500.0;
	gone[6] = 501.0;
	AssertFalse("two of a later group", DropLoading_Step(gone, sizeof(gone), 501.0, noted));
	gone[7] = 502.0;
	AssertTrue("a later group", DropLoading_Step(gone, sizeof(gone), 502.0, noted));
}

void Test_GivenUp()
{
	AssertTrue("silent for 3 minutes on a full server", DropLoading_IsGivenUp(100.0, 280.0, false, true));
	AssertFalse("not that long yet", DropLoading_IsGivenUp(100.0, 279.0, false, true));
	AssertFalse("others can still join", DropLoading_IsGivenUp(100.0, 390.0, false, false));
	AssertFalse("played here before this map", DropLoading_IsGivenUp(100.0, 390.0, true, true));
	AssertFalse("answers", DropLoading_IsGivenUp(0.0, 390.0, false, true));
}

void Test_Piles()
{
	float piles[DROPGROUP_PILES][3], distance;
	int sizes[DROPGROUP_PILES];
	float a[3] = { 0.0, 0.0, 0.0 }, b[3] = { 100.0, 0.0, 0.0 }, c[3] = { 1000.0, 0.0, 0.0 };
	AssertEq("no piles", DropGroup_NearestPile(a, piles, 0, distance), -1);
	int count = DropGroup_AddToPile(a, piles, sizes, 0);
	count = DropGroup_AddToPile(b, piles, sizes, count);
	AssertEq("two close ones", count, 1);
	AssertEq("both are in it", sizes[0], 2);
	AssertEq("its middle", RoundToNearest(piles[0][0]), 50);
	count = DropGroup_AddToPile(c, piles, sizes, count);
	AssertEq("one far away", count, 2);
	AssertEq("the nearest", DropGroup_NearestPile(b, piles, count, distance), 0);
	AssertEq("how far", RoundToNearest(distance), 50);
}

void Test_ManyPiles()
{
	float piles[DROPGROUP_PILES][3], at[3];
	int sizes[DROPGROUP_PILES];
	int count = 0;
	for (int i = 0; i < DROPGROUP_PILES + 5; i++)
	{
		at[0] = i * 1000.0;
		count = DropGroup_AddToPile(at, piles, sizes, count);
	}
	AssertEq("never more than there is room for", count, DROPGROUP_PILES);
	int all = 0;
	for (int i = 0; i < count; i++)
	{
		all += sizes[i];
	}
	AssertEq("none is lost", all, DROPGROUP_PILES + 5);
}

void Test_Append()
{
	char line[8] = "ab";
	AssertFalse("too long", DropGroup_Append(line, sizeof(line), "123456"));
	AssertStrEq("unchanged", line, "ab");
	AssertFalse("no spare room", DropGroup_Append(line, sizeof(line), "123", 3));
	AssertTrue("fits", DropGroup_Append(line, sizeof(line), "12345"));
	AssertStrEq("added", line, "ab12345");
}
