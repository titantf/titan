// Tests of the pure parts of the mission rating (titan-mvm/rating-pure.sp, #1483): TF2's credit
// limits, the stars of a time, and the texts for both.
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/times-pure.sp"
#include "../titan-mvm/rating-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm rating",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/rating-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

static const int s_iTimes[RATING_TIMES] = { 2160, 2700, 3240, 4320 };

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-rating");
	Tests_Run("Rating_Grade", Test_Grade);
	Tests_Run("Rating_CreditText", Test_CreditText);
	Tests_Run("Rating_Stars", Test_Stars);
	Tests_Run("Rating_NextText", Test_NextText);
	Tests_Run("Rating_TimesText", Test_TimesText);
	Tests_Run("Rating_WaveText", Test_WaveText);
	Tests_Run("Rating_StarText", Test_StarText);
	Tests_Run("Rating_JumpShare (#2712)", Test_JumpShare);
	Tests_End();
}

static void Grade_Is(int acquired, int dropped, const char[] want)
{
	char out[4], label[48];
	Rating_Grade(acquired, dropped, out, sizeof(out));
	FormatEx(label, sizeof(label), "%d of %d", acquired, dropped);
	AssertStrEq(label, out, want);
}

void Test_Grade()
{
	Grade_Is(1000, 1000, "A+");
	Grade_Is(999, 1000, "A");
	Grade_Is(900, 1000, "A");
	Grade_Is(899, 1000, "B");
	Grade_Is(800, 1000, "B");
	Grade_Is(799, 1000, "C");
	Grade_Is(700, 1000, "C");
	Grade_Is(699, 1000, "D");
	Grade_Is(600, 1000, "D");
	Grade_Is(599, 1000, "F");
	Grade_Is(0, 1000, "F");
	Grade_Is(5000, 1000, "A+");
	Grade_Is(0, 0, "");
}

void Test_CreditText()
{
	char out[64];
	Rating_CreditText(1000, 1000, out, sizeof(out));
	AssertStrEq("all", out, "A+, all of them picked up");
	Rating_CreditText(9999, 10000, out, sizeof(out));
	AssertStrEq("nearly all is not 100%", out, "A, 99% picked up");
	Rating_CreditText(850, 1000, out, sizeof(out));
	AssertStrEq("a part", out, "B, 85% picked up");
	Rating_CreditText(0, 0, out, sizeof(out));
	AssertStrEq("nothing dropped", out, "none dropped");
}

void Test_Stars()
{
	AssertEq("fast", Rating_Stars(1000000, s_iTimes), 5);
	AssertEq("the 5 star time itself", Rating_Stars(2160000, s_iTimes), 5);
	AssertEq("a millisecond late", Rating_Stars(2160001, s_iTimes), 4);
	AssertEq("3 stars", Rating_Stars(3240000, s_iTimes), 3);
	AssertEq("2 stars", Rating_Stars(4320000, s_iTimes), 2);
	AssertEq("any clear", Rating_Stars(43200000, s_iTimes), 1);
}

void Test_NextText()
{
	char out[48];
	Rating_NextText(0, s_iTimes, out, sizeof(out));
	AssertStrEq("start", out, "★★★★★ 36:00");
	Rating_NextText(2160001, s_iTimes, out, sizeof(out));
	AssertStrEq("after the first", out, "★★★★ 45:00");
	Rating_NextText(4000000, s_iTimes, out, sizeof(out));
	AssertStrEq("the last", out, "★★ 1:12:00");
	Rating_NextText(5000000, s_iTimes, out, sizeof(out));
	AssertStrEq("all over", out, "★");
}

void Test_TimesText()
{
	char out[128];
	Rating_TimesText(s_iTimes, out, sizeof(out));
	AssertStrEq("all four", out, "★★★★★ 36:00, ★★★★ 45:00, ★★★ 54:00, ★★ 1:12:00");
}

void Test_WaveText()
{
	char out[128];
	AssertTrue("all known", Rating_WaveText(155, 170120, 151004, "Name +2", out, sizeof(out)));
	AssertStrEq("all known", out, "★★★★★ 2:35, your best 2:50.120, best of all 2:31.004 by Name +2");
	Rating_WaveText(0, 0, Times_Whole(151), "", out, sizeof(out));
	AssertStrEq("only a best time, an old one", out, "best of all 2:31");
	Rating_WaveText(155, 0, 0, "", out, sizeof(out));
	AssertStrEq("only the star time", out, "★★★★★ 2:35");
	AssertFalse("nothing known", Rating_WaveText(0, 0, 0, "", out, sizeof(out)));
	AssertStrEq("nothing known", out, "");
}

void Test_JumpShare()
{
	AssertEq("every wave won", Rating_JumpShare(100, 7, 7), 100);
	AssertEq("only the last one", Rating_JumpShare(100, 1, 7), 14);
	AssertEq("all but one", Rating_JumpShare(100, 6, 7), 85);
	AssertEq("a mission too short for rewards", Rating_JumpShare(10, 1, 20), 1);
}

void Test_StarText()
{
	char out[RATING_STARS_LEN];
	Rating_StarText(1, out, sizeof(out));
	AssertStrEq("one", out, "★");
	Rating_StarText(4, out, sizeof(out));
	AssertStrEq("more", out, "★★★★");
	Rating_StarText(5, out, sizeof(out));
	AssertStrEq("all", out, "★★★★★");
}
