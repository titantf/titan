// Tests of the run timer's texts (titan-mvm/timer-pure.sp, #1653, #1764): wave 1, later waves, a
// break, a won and lost wave, the end of the run, no record yet, one star, not ranked, invalid, old times in whole
// seconds, every setting.
// Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-mvm/times-pure.sp"
#include "../titan-mvm/rating-pure.sp"
#include "../titan-mvm/timer-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-mvm timer",
	author = "Titan",
	description = "SourceMod tests of titan-mvm/timer-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

static const int s_iLimits[RATING_TIMES] = { 70, 90, 110, 140 };

#define SHOW_ALL (TIMER_SHOW_PR | TIMER_SHOW_WR | TIMER_SHOW_STARS)

public void OnPluginStart()
{
	Tests_Begin("titan-mvm-timer");
	Tests_Run("Timer_CenterText: running", Test_Running);
	Tests_Run("Timer_CenterText: break", Test_Setup);
	Tests_Run("Timer_CenterText: won", Test_Won);
	Tests_Run("Timer_CenterText: finished", Test_Finished);
	Tests_Run("Timer_CenterText: lost", Test_Lost);
	Tests_Run("Timer_PanelText: records", Test_Panel);
	Tests_Run("Timer_PanelText: nothing known", Test_PanelNew);
	Tests_Run("Timer_PanelText: settings", Test_PanelSettings);
	Tests_Run("Timer_PanelText: stars step down", Test_PanelSteps);
	Tests_Run("Timer_PanelText: estimated", Test_PanelEstimated);
	Tests_Run("Timer_PanelText: room", Test_PanelRoom);
	Tests_Run("Timer_JoinPanel", Test_JoinPanel);
	Tests_Run("Timer_StarLost", Test_StarLost);
	Tests_Run("Timer_Holder", Test_Holder);
	Tests_End();
}

/** `wave` at 1:05.250 of a run at `run` ms. */
static void Clock_Is(const char[] label, int state, int wave, int run, int clock, int waveBest, int runBest, const char[] want)
{
	TimerView view;
	view.state = state;
	view.wave = wave;
	view.waveMs = state == TIMER_SETUP ? 0 : 65250;
	view.runMs = run;
	view.waveBest = waveBest;
	view.runBest = runBest;
	char out[160];
	Timer_CenterText(view, clock, out, sizeof(out));
	AssertStrEq(label, out, want);
}

/** Wave 5 at 1:05.250 of a run at 12:34.567. */
static void Center_Is(const char[] label, int state, int clock, int waveBest, int runBest, const char[] want)
{
	Clock_Is(label, state, 5, 754567, clock, waveBest, runBest, want);
}

void Test_Running()
{
	Center_Is("both", TIMER_RUNNING, TIMER_CLOCK_BOTH, 69500, 0, "12:34.567 (+1:05.250)\n[Wave 5]");
	Center_Is("wave only", TIMER_RUNNING, TIMER_CLOCK_WAVE, 69500, 0, "1:05.250\n[Wave 5]");
	Center_Is("run only", TIMER_RUNNING, TIMER_CLOCK_RUN, 69500, 0, "12:34.567\n[Wave 5]");
	Clock_Is("wave 1 has the same shape", TIMER_RUNNING, 1, 65250, TIMER_CLOCK_BOTH, 0, 0, "1:05.250 (+1:05.250)\n[Wave 1]");
	Clock_Is("over an hour", TIMER_RUNNING, 10, 3725004, TIMER_CLOCK_BOTH, 0, 0, "1:02:05.004 (+1:05.250)\n[Wave 10]");
}

void Test_Setup()
{
	Center_Is("both", TIMER_SETUP, TIMER_CLOCK_BOTH, 69500, 0, "12:34.567\n[Setup]");
	Center_Is("wave only", TIMER_SETUP, TIMER_CLOCK_WAVE, 69500, 0, "0:00.000\n[Setup]");
	Center_Is("run only", TIMER_SETUP, TIMER_CLOCK_RUN, 69500, 0, "12:34.567\n[Setup]");
	Clock_Is("before wave 1", TIMER_SETUP, 1, 0, TIMER_CLOCK_BOTH, 0, 0, "0:00.000\n[Setup]");
}

void Test_Won()
{
	Center_Is("faster", TIMER_WON, TIMER_CLOCK_BOTH, 69500, 0, "12:34.567 (+1:05.250)\n[Wave 5 done, 0:04.250 faster]");
	Center_Is("slower", TIMER_WON, TIMER_CLOCK_WAVE, 60000, 0, "1:05.250\n[Wave 5 done, 0:05.250 slower]");
	Center_Is("equal", TIMER_WON, TIMER_CLOCK_BOTH, 65250, 0, "12:34.567 (+1:05.250)\n[Wave 5 done, same time]");
	Center_Is("an old time", TIMER_WON, TIMER_CLOCK_BOTH, Times_Whole(69), 0, "12:34.567 (+1:05.250)\n[Wave 5 done, 0:03 faster]");
	Center_Is("an old time, the same second", TIMER_WON, TIMER_CLOCK_BOTH, Times_Whole(65), 0, "12:34.567 (+1:05.250)\n[Wave 5 done, same time]");
	Center_Is("no time before", TIMER_WON, TIMER_CLOCK_BOTH, 0, 0, "12:34.567 (+1:05.250)\n[Wave 5 done, first time]");
	Center_Is("run only", TIMER_WON, TIMER_CLOCK_RUN, 69500, 0, "12:34.567\n[Wave 5 done, 0:04.250 faster]");
}

void Test_Finished()
{
	Center_Is("both", TIMER_FINISHED, TIMER_CLOCK_BOTH, 69500, 764667, "12:34.567 (+1:05.250)\n[Mission done, 0:10.100 faster]");
	Center_Is("run only", TIMER_FINISHED, TIMER_CLOCK_RUN, 0, 0, "12:34.567\n[Mission done, first time]");
	Center_Is("wave only", TIMER_FINISHED, TIMER_CLOCK_WAVE, 69500, 764667, "1:05.250\n[Wave 5 done, 0:04.250 faster]");
}

void Test_Lost()
{
	Center_Is("both", TIMER_LOST, TIMER_CLOCK_BOTH, 69500, 0, "12:34.567 (+1:05.250)\n[Wave 5 lost]");
	Center_Is("wave only", TIMER_LOST, TIMER_CLOCK_WAVE, 69500, 0, "1:05.250\n[Wave 5 lost]");
	Center_Is("run only", TIMER_LOST, TIMER_CLOCK_RUN, 69500, 0, "12:34.567\n[Wave 5 lost]");
}

static void Panel_Is(const char[] label, int show, int best, int record, int ms, bool counting, bool known, int state, const char[] want)
{
	char out[256];
	Timer_PanelText("Wave 5", show, best, record, "Medic", ms, counting, known, s_iLimits, state, out, sizeof(out));
	AssertStrEq(label, out, want);
}

void Test_Panel()
{
	Panel_Is("5 stars", SHOW_ALL, 151500, 125004, 65250, true, true, TIMES_STATE_RANKED,
		"Wave 5  ★★★★★ 1:10\nPR  2:31.500 (-1:26.250)\nWR  2:05.004 (-0:59.754)  Medic\n");
	Panel_Is("the next limit", SHOW_ALL, 151500, 125004, 71000, true, true, TIMES_STATE_RANKED,
		"Wave 5  ★★★★ 1:30\nPR  2:31.500 (-1:20.500)\nWR  2:05.004 (-0:54.004)  Medic\n");
	Panel_Is("one star has no time", SHOW_ALL, 151500, 125004, 141000, true, true, TIMES_STATE_RANKED,
		"Wave 5  ★\nPR  2:31.500 (-0:10.500)\nWR  2:05.004 (+0:15.996)  Medic\n");
	Panel_Is("a break counts nothing down", SHOW_ALL, 151500, 125004, 0, false, true, TIMES_STATE_RANKED,
		"Wave 5  ★★★★★ 1:10\nPR  2:31.500\nWR  2:05.004  Medic\n");
	Panel_Is("not ranked", SHOW_ALL, 151500, 125004, 65250, true, true, TIMES_STATE_UNRANKED,
		"Wave 5 (unranked)  ★★★★★ 1:10\nPR  2:31.500 (-1:26.250)\nWR  2:05.004 (-0:59.754)  Medic\n");
	Panel_Is("invalid", SHOW_ALL, 151500, 125004, 65250, true, true, TIMES_STATE_INVALID,
		"Wave 5 (invalid)  ★★★★★ 1:10\nPR  2:31.500 (-1:26.250)\nWR  2:05.004 (-0:59.754)  Medic\n");
	Panel_Is("old times", SHOW_ALL, Times_Whole(151), Times_Whole(125), 65250, true, true, TIMES_STATE_RANKED,
		"Wave 5  ★★★★★ 1:10\nPR  2:31 (-1:25)\nWR  2:05 (-0:59)  Medic\n");
}

void Test_PanelNew()
{
	Panel_Is("no times", SHOW_ALL, 0, 0, 0, true, false, TIMES_STATE_RANKED, "Wave 5  no star times\nPR  none yet\nWR  none yet\n");
	Panel_Is("no time of the player", SHOW_ALL, 0, 125004, 65250, true, false, TIMES_STATE_RANKED,
		"Wave 5  no star times\nPR  none yet\nWR  2:05.004 (-0:59.754)  Medic\n");
}

static void Estimated_Is(const char[] label, int show, bool known, const char[] want)
{
	char out[256];
	Timer_PanelText("Mission", show, 0, 0, "", 65250, true, known, s_iLimits, TIMES_STATE_RANKED, out, sizeof(out), true);
	AssertStrEq(label, out, want);
}

void Test_PanelEstimated()
{
	Estimated_Is("with star times", SHOW_ALL, true, "Mission  ★★★★★ 1:10 estimated\nPR  none yet\nWR  none yet\n");
	Estimated_Is("without star times", TIMER_SHOW_STARS, false, "Mission  no star times\n");
	Estimated_Is("stars off", TIMER_SHOW_PR, true, "Mission\nPR  none yet\n");
}

void Test_PanelSettings()
{
	Panel_Is("PR", TIMER_SHOW_PR, 151500, 125004, 65250, true, true, TIMES_STATE_RANKED, "Wave 5\nPR  2:31.500 (-1:26.250)\n");
	Panel_Is("WR", TIMER_SHOW_WR, 151500, 125004, 65250, true, true, TIMES_STATE_RANKED, "Wave 5\nWR  2:05.004 (-0:59.754)  Medic\n");
	Panel_Is("stars", TIMER_SHOW_STARS, 151500, 125004, 65250, true, true, TIMES_STATE_RANKED, "Wave 5  ★★★★★ 1:10\n");
	Panel_Is("all off", 0, 151500, 125004, 65250, true, true, TIMES_STATE_RANKED, "");
	Panel_Is("only stars, not known", TIMER_SHOW_STARS, 151500, 125004, 65250, true, false, TIMES_STATE_UNRANKED, "Wave 5 (unranked)  no star times\n");
}

static void Stars_Is(const char[] label, int ms, const char[] want)
{
	Panel_Is(label, TIMER_SHOW_STARS, 0, 0, ms, true, true, TIMES_STATE_RANKED, want);
}

/** One wave that goes on: a star less the millisecond after each limit, with the next limit. */
void Test_PanelSteps()
{
	Stars_Is("on the 5 star limit", 70000, "Wave 5  ★★★★★ 1:10\n");
	Stars_Is("past it", 70001, "Wave 5  ★★★★ 1:30\n");
	Stars_Is("on the 4 star limit", 90000, "Wave 5  ★★★★ 1:30\n");
	Stars_Is("past that", 90001, "Wave 5  ★★★ 1:50\n");
	Stars_Is("past the 3 star limit", 110001, "Wave 5  ★★ 2:20\n");
	Stars_Is("past the 2 star limit", 140001, "Wave 5  ★\n");
}

static void Join_Is(const char[] label, const char[] wave, const char[] mission, const char[] want)
{
	char out[256];
	Timer_JoinPanel(wave, mission, out, sizeof(out));
	AssertStrEq(label, out, want);
}

void Test_JoinPanel()
{
	Join_Is("a blank line before the mission", "Wave 5\nWR  none yet\n", "Mission\nWR  none yet\n", "Wave 5\nWR  none yet\n \nMission\nWR  none yet\n");
	Join_Is("the wave alone", "Wave 5\n", "", "Wave 5\n");
	Join_Is("the mission alone", "", "Mission\n", "Mission\n");
	Join_Is("nothing", "", "", "");
}

void Test_StarLost()
{
	int before = Timer_StarsLeft(5, 5);
	AssertFalse("the same", Timer_StarLost(before, before));
	AssertTrue("the wave", Timer_StarLost(before, Timer_StarsLeft(4, 5)));
	AssertTrue("the mission", Timer_StarLost(before, Timer_StarsLeft(5, 4)));
	AssertTrue("both", Timer_StarLost(before, Timer_StarsLeft(4, 4)));
	AssertFalse("a new wave", Timer_StarLost(Timer_StarsLeft(2, 4), Timer_StarsLeft(5, 4)));
	AssertFalse("a new wave, the mission one less", Timer_StarLost(Timer_StarsLeft(2, 4), Timer_StarsLeft(5, 3)));
	AssertFalse("the first look", Timer_StarLost(0, before));
	AssertFalse("star times gone", Timer_StarLost(before, 0));
}

/** The longest the wave and the mission get stays within the 254 bytes titan-hud has for a panel. */
void Test_PanelRoom()
{
	int limits[RATING_TIMES] = { 40000, 41000, 42000, 43000 };
	char wave[256], mission[256], both[256];
	Timer_PanelText("Wave 181", SHOW_ALL, 43100123, 43100123, "12345678", 36000000, true, true, limits, TIMES_STATE_RANKED, wave, sizeof(wave), true);
	AssertStrEq("a holder that fits", wave,
		"Wave 181  ★★★★★ 11:06:40 estimated\nPR  11:58:20.123 (-1:58:20.123)\nWR  11:58:20.123 (-1:58:20.123)  12345678\n");
	Timer_PanelText("Mission", SHOW_ALL, 43100123, 43100123, "12345678901234567890", 36000000, true, true, limits, TIMES_STATE_UNRANKED, mission, sizeof(mission), true);
	AssertStrEq("a holder that does not fit", mission,
		"Mission (unranked)  ★★★★★ 11:06:40 estimated\nPR  11:58:20.123 (-1:58:20.123)\nWR  11:58:20.123 (-1:58:20.123)\n");
	Timer_JoinPanel(wave, mission, both, sizeof(both));
	AssertTrue("both fit, with the blank lines", strlen(both) + 2 <= 254);
}

static void Holder_Is(const char[] name, const char[] want)
{
	char out[64];
	strcopy(out, sizeof(out), name);
	Timer_Holder(out);
	AssertStrEq(want, out, want);
}

void Test_Holder()
{
	Holder_Is("Medic", "Medic");
	Holder_Is(" two\nlines ", "two lines");
	Holder_Is("12345678901234567890123", "12345678901234567890");
	Holder_Is("1234567890123456789é", "1234567890123456789"); // the letter has two bytes
}
