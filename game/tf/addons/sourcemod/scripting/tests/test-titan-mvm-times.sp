// Tests of the pure parts of the wave and mission times (titan-mvm/times-pure.sp, #1443): the clock
// text, what keeps a run off the ranked boards, and the line that compares a time with the best one.
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/times-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm times",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/times-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-times");
	Tests_Run("Times_Clock", Test_Clock);
	Tests_Run("Times_StartFlaw", Test_StartFlaw);
	Tests_Run("Times_ReasonId", Test_ReasonId);
	Tests_Run("Times_Compare", Test_Compare);
	Tests_End();
}

static void Clock_Is(int seconds, const char[] want)
{
	char out[16];
	Times_Clock(seconds, out, sizeof(out));
	AssertStrEq(want, out, want);
}

void Test_Clock()
{
	Clock_Is(0, "0:00");
	Clock_Is(62, "1:02");
	Clock_Is(3599, "59:59");
	Clock_Is(3725, "1:02:05");
	Clock_Is(-5, "0:00");
}

void Test_StartFlaw()
{
	AssertEq("wave 1 is a new run", Times_StartFlaw(1, 4, true), TIMES_RANKED);
	AssertEq("the next wave", Times_StartFlaw(3, 2, true), TIMES_RANKED);
	AssertEq("a skipped wave", Times_StartFlaw(5, 2, true), TIMES_SKIPPED);
	AssertEq("a wave played again", Times_StartFlaw(2, 2, true), TIMES_SKIPPED);
	AssertEq("wave 1 not seen", Times_StartFlaw(3, 0, false), TIMES_LATE);
}

void Test_ReasonId()
{
	char out[16];
	Times_ReasonId(TIMES_RANKED, out, sizeof(out));
	AssertStrEq("ranked is empty", out, "");
	Times_ReasonId(TIMES_CHEATS, out, sizeof(out));
	AssertStrEq("first", out, "cheats");
	Times_ReasonId(TIMES_LATE, out, sizeof(out));
	AssertStrEq("last", out, "late");
}

static void Compare_Is(int seconds, int best, bool record, const char[] want)
{
	char out[96];
	Times_Compare(seconds, best, record, out, sizeof(out));
	AssertStrEq(want, out, want);
}

void Test_Compare()
{
	Compare_Is(90, -1, true, "new record, the first ranked time");
	Compare_Is(90, 100, true, "new record, 0:10 faster than 1:40");
	Compare_Is(90, 80, false, "best time 1:20, 0:10 faster");
	Compare_Is(90, 90, false, "as fast as the best time, 1:30");
	Compare_Is(90, 100, false, "best time 1:40, 0:10 slower");
	Compare_Is(90, -1, false, "no ranked time yet");
}
