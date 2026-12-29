// Tests of the pure parts of the wave and mission times (titan-mvm/times-pure.sp, #1443, #1832): the
// text of a time in milliseconds and of an old one in seconds, game ticks, what keeps a run off the
// ranked boards, and the line that compares a time with the best one.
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
	Tests_Run("Times_Text", Test_Text);
	Tests_Run("Times_TicksToMs", Test_Ticks);
	Tests_Run("Times_Pack", Test_Pack);
	Tests_Run("Times_IsLate, Times_IsSkip", Test_Start);
	Tests_Run("Times_CarryAfterReset", Test_Carry);
	Tests_Run("Times_JumpSkips", Test_Jump);
	Tests_Run("Times_ReasonId", Test_ReasonId);
	Tests_Run("Times_IsAgain", Test_Again);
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

static void Text_Is(int time, const char[] want)
{
	char out[TIMES_LEN];
	Times_Text(time, out, sizeof(out));
	AssertStrEq(want, out, want);
}

void Test_Text()
{
	Text_Is(0, "0:00.000");
	Text_Is(45000, "0:45.000");
	Text_Is(62007, "1:02.007");
	Text_Is(1294567, "21:34.567");
	Text_Is(3599999, "59:59.999");
	Text_Is(3723004, "1:02:03.004");
	Text_Is(43100123, "11:58:20.123");
	Text_Is(-5, "0:00.000");
	// An old time has no milliseconds: none are made up.
	Text_Is(Times_Whole(1294), "21:34");
	Text_Is(Times_Whole(43200), "12:00:00");
}

/** 66.67 ticks a second. The count is a whole number, so hours of play or days of uptime add no error. */
void Test_Ticks()
{
	AssertEq("one tick", Times_TicksToMs(1, 0.015), 15);
	AssertEq("a wave", Times_TicksToMs(4157, 0.015), 62355);
	AssertEq("three hours", Times_TicksToMs(720000, 0.015), 10800000);
	AssertEq("before the start", Times_TicksToMs(-3, 0.015), 0);
	int sum;
	for (int wave = 0; wave < 7; wave++)
	{
		sum += Times_TicksToMs(12001, 0.015);
	}
	AssertEq("the mission is the sum of its waves", sum, 7 * 180015);
}

void Test_Pack()
{
	int data = Times_Pack(7, 10800000);
	AssertEq("wave", Times_PackedWave(data), 7);
	AssertEq("its time", Times_PackedMs(data), 10800000);
	data = Times_Pack(0, 43200000);
	AssertEq("mission", Times_PackedWave(data), 0);
	AssertEq("its time of 12 hours", Times_PackedMs(data), 43200000);
	data = Times_Pack(0, 0);
	AssertEq("mission of no time", Times_PackedWave(data), 0);
	AssertEq("no time", Times_PackedMs(data), 0);
	// Skullcove Int Ultimate has 181 waves (#1981); the last one is the most there can be.
	static const int waves[] = { 1, 64, 65, 100, 101, 127, 128, 181, TIMES_WAVES };
	static const int times[] = { 0, 1, 62345, 10800000 };
	char label[32];
	for (int i = 0; i < sizeof(waves); i++)
	{
		for (int j = 0; j < sizeof(times); j++)
		{
			data = Times_Pack(waves[i], times[j]);
			FormatEx(label, sizeof(label), "wave %d, %d ms", waves[i], times[j]);
			AssertEq(label, Times_PackedWave(data), waves[i]);
			AssertEq(label, Times_PackedMs(data), times[j]);
		}
	}
	data = Times_Pack(5, 90000000);
	AssertEq("a time too long for a cell keeps its wave", Times_PackedWave(data), 5);
	data = Times_Pack(TIMES_WAVES + 1, 5);
	AssertEq("a wave too many keeps its time", Times_PackedMs(data), 5);
}

void Test_Start()
{
	AssertFalse("wave 1 is a new run", Times_IsSkip(1, 4, true) || Times_IsLate(1, true));
	AssertFalse("the next wave", Times_IsSkip(3, 2, true) || Times_IsLate(3, true));
	AssertTrue("a skipped wave", Times_IsSkip(5, 2, true));
	AssertTrue("a wave played again", Times_IsSkip(2, 2, true));
	AssertTrue("wave 1 not seen is late", Times_IsLate(3, false));
	AssertFalse("wave 1 not seen is no skip", Times_IsSkip(3, 0, false));
}

/** A jump back to wave 1 keeps the cash of the waves before, so the next run is marked (#3689). */
void Test_Carry()
{
	AssertEq("the mission starts over", Times_CarryAfterReset(TIMES_CASH, false, 7), 0);
	AssertEq("nothing to clear", Times_CarryAfterReset(0, false, 7), 0);
	AssertEq("a jump marks it", Times_CarryAfterReset(0, true, 7), 7);
	AssertEq("the first mark stays", Times_CarryAfterReset(3, true, 7), 3);
	AssertEq("a jump alone uses no Cash Pack", Times_CarryAfterReset(TIMES_RANKED, true, TIMES_RANKED), TIMES_RANKED);
	AssertEq("a Cash Pack before the jump counts", Times_CarryAfterReset(TIMES_CASH, true, TIMES_RANKED), TIMES_CASH);
}

/** Attack on Teufort jumps to the wave that is next anyway: a side change, a wave won by objective (#4897). */
void Test_Jump()
{
	AssertFalse("a side change between waves", Times_JumpSkips(4, 4, 0));
	AssertFalse("a side change before wave 1", Times_JumpSkips(1, 1, 0));
	AssertFalse("on to the next wave after a won one", Times_JumpSkips(5, 4, 4));
	AssertTrue("a wave left out", Times_JumpSkips(5, 4, 0));
	AssertTrue("a wave left out after a won one", Times_JumpSkips(6, 4, 4));
	AssertTrue("the won wave again", Times_JumpSkips(4, 4, 4));
	AssertTrue("back to wave 1", Times_JumpSkips(1, 5, 0));
}

void Test_ReasonId()
{
	char out[16];
	Times_ReasonId(TIMES_RANKED, out, sizeof(out));
	AssertStrEq("ranked is empty", out, "");
	Times_ReasonId(TIMES_CASH, out, sizeof(out));
	AssertStrEq("first", out, "cash");
	Times_ReasonId(TIMES_LATE, out, sizeof(out));
	AssertStrEq("last", out, "late");
}

/** A command that ends a ranked run: the same one twice within 10 seconds (#1982). */
void Test_Again()
{
	AssertFalse("nothing before", Times_IsAgain("", 0.0, "7 sm_slay @blue", 5.0));
	AssertTrue("the same", Times_IsAgain("7 sm_slay @blue", 100.0, "7 sm_slay @blue", 104.0));
	AssertTrue("just in time", Times_IsAgain("7 sm_slay @blue", 100.0, "7 sm_slay @blue", 110.0));
	AssertFalse("too late", Times_IsAgain("7 sm_slay @blue", 100.0, "7 sm_slay @blue", 110.5));
	AssertFalse("another target", Times_IsAgain("7 sm_slay @blue", 100.0, "7 sm_slay @red", 101.0));
	AssertFalse("another command", Times_IsAgain("7 sm_slay @blue", 100.0, "7 sm_burn @blue", 101.0));
	AssertFalse("somebody else", Times_IsAgain("7 sm_slay @blue", 100.0, "8 sm_slay @blue", 101.0));
	AssertFalse("the clock started over", Times_IsAgain("7 sm_slay @blue", 100.0, "7 sm_slay @blue", 3.0));
}

static void Compare_Is(int time, int best, bool record, const char[] want)
{
	char out[96];
	Times_Compare(time, best, record, out, sizeof(out));
	AssertStrEq(want, out, want);
}

void Test_Compare()
{
	Compare_Is(90120, 0, true, "new record, the first ranked time");
	Compare_Is(90120, 100000, true, "new record, 0:09.880 faster than 1:40.000");
	Compare_Is(90120, 90123, true, "new record, 0:00.003 faster than 1:30.123");
	Compare_Is(90120, 80000, false, "best time 1:20.000, 0:10.120 faster");
	Compare_Is(90120, 90120, false, "as fast as the best time, 1:30.120");
	Compare_Is(90120, 100000, false, "best time 1:40.000, 0:09.880 slower");
	Compare_Is(90120, 0, false, "no ranked time yet");
	// Against an old time in whole seconds.
	Compare_Is(90120, Times_Whole(80), false, "best time 1:20, 0:10 faster");
	Compare_Is(79500, Times_Whole(90), true, "new record, 0:10 faster than 1:30");
	Compare_Is(89500, Times_Whole(90), true, "new record, just under 1:30");
	Compare_Is(90120, Times_Whole(90), false, "as fast as the best time, 1:30");
}
