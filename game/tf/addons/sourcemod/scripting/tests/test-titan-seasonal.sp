// Tests of titan-seasonal's holiday calendar logic (titan-seasonal/pure.sp):
// the bootstrap paths and what a forced `titan_force_holiday` value switches
// on. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-seasonal/pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-seasonal",
	author = "Titan",
	description = "SourceMod tests of titan-seasonal/pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-seasonal");
	Tests_Run("Holiday_ActivePath", Test_ActivePath);
	Tests_Run("Holiday_ApplyForced single", Test_ForcedSingle);
	Tests_Run("Holiday_ApplyForced groups", Test_ForcedGroups);
	Tests_Run("Holiday_ApplyForced out of range", Test_ForcedOutOfRange);
	Tests_End();
}

static int CountActive(bool holidays[Holiday_Count])
{
	int count = 0;
	for (int i = 0; i < view_as<int>(Holiday_Count); i++)
	{
		if (holidays[i])
		{
			count++;
		}
	}
	return count;
}

void Test_ActivePath()
{
	char path[64];
	Holiday_ActivePath(Holiday_Lunar, path, sizeof(path));
	AssertStrEq("first holiday", path, "seasonal.active.lunar");
	Holiday_ActivePath(Holiday_AprilFoolsPhase1, path, sizeof(path));
	AssertStrEq("phase key", path, "seasonal.active.aprilFoolsPhase1");
	Holiday_ActivePath(Holiday_ChristmasPhase2, path, sizeof(path));
	AssertStrEq("last holiday", path, "seasonal.active.christmasPhase2");
}

void Test_ForcedSingle()
{
	bool holidays[Holiday_Count];
	Holiday_ApplyForced(1, holidays);
	AssertTrue("1 is Lunar New Year", holidays[Holiday_Lunar]);
	AssertEq("1 forces one holiday", CountActive(holidays), 1);

	for (int i = 0; i < view_as<int>(Holiday_Count); i++)
	{
		holidays[i] = true;
	}
	Holiday_ApplyForced(2, holidays);
	AssertTrue("2 is Valentines", holidays[Holiday_Valentines]);
	AssertEq("2 clears every other holiday", CountActive(holidays), 1);

	Holiday_ApplyForced(5, holidays);
	AssertTrue("5 is Rick May", holidays[Holiday_RickMay]);
	AssertEq("5 forces one holiday", CountActive(holidays), 1);

	Holiday_ApplyForced(6, holidays);
	AssertTrue("6 is the birthday", holidays[Holiday_Birthday]);
	AssertEq("6 forces one holiday", CountActive(holidays), 1);
}

void Test_ForcedGroups()
{
	bool holidays[Holiday_Count];
	Holiday_ApplyForced(3, holidays);
	AssertTrue("3: April Fools", holidays[Holiday_AprilFools]);
	AssertTrue("3: April Fools phase 1", holidays[Holiday_AprilFoolsPhase1]);
	AssertEq("3 forces the April Fools group", CountActive(holidays), 2);

	Holiday_ApplyForced(4, holidays);
	AssertTrue("4: April Fools", holidays[Holiday_AprilFools]);
	AssertEq("4 forces the April Fools group", CountActive(holidays), 2);

	Holiday_ApplyForced(8, holidays);
	AssertTrue("8: Halloween", holidays[Holiday_Halloween]);
	AssertTrue("8: Halloween phase 1", holidays[Holiday_HalloweenPhase1]);
	AssertEq("8 forces the Halloween group", CountActive(holidays), 2);

	Holiday_ApplyForced(10, holidays);
	AssertTrue("10: Christmas", holidays[Holiday_Christmas]);
	AssertTrue("10: Christmas phase 1", holidays[Holiday_ChristmasPhase1]);
	AssertTrue("10: Christmas phase 2", holidays[Holiday_ChristmasPhase2]);
	AssertEq("10 forces the Christmas group", CountActive(holidays), 3);

	Holiday_ApplyForced(11, holidays);
	AssertEq("11 forces the Christmas group", CountActive(holidays), 3);
}

void Test_ForcedOutOfRange()
{
	bool holidays[Holiday_Count];
	holidays[Holiday_Lunar] = true;
	Holiday_ApplyForced(12, holidays);
	AssertEq("12 is no holiday", CountActive(holidays), 0);
}
