// Tests of titan-server/staged-pure.sp (#1527, #2770): when a plugin update on disk may change the map.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-server/staged-pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-server plugin updates",
	author = "Titan",
	description = "SourceMod tests of titan-server/staged-pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-server-staged");
	Tests_Run("Staged_StepAt wait, round end, now", Test_StagedStep);
	Tests_Run("Staged_WarnMark 10, 5 and 1 min once each", Test_StagedWarn);
	Tests_Run("Staged_ShowPause the minutes of the New Year shows", Test_StagedShowPause);
	Tests_End();
}

void Test_StagedStep()
{
	AssertTrue("just staged", Staged_StepAt(0, 10800) == StagedStep_Wait);
	AssertTrue("a second short", Staged_StepAt(10799, 10800) == StagedStep_Wait);
	AssertTrue("3 h", Staged_StepAt(10800, 10800) == StagedStep_RoundEnd);
	AssertTrue("just under 6 h", Staged_StepAt(21599, 10800) == StagedStep_RoundEnd);
	AssertTrue("6 h", Staged_StepAt(21600, 10800) == StagedStep_Now);
}

void Test_StagedWarn()
{
	AssertTrue("3 h: nothing yet", Staged_WarnMark(10800, 10800, 0) == 0);
	AssertTrue("10 min left", Staged_WarnMark(21000, 10800, 0) == 10);
	AssertTrue("not twice", Staged_WarnMark(21030, 10800, 10) == 0);
	AssertTrue("5 min left", Staged_WarnMark(21300, 10800, 10) == 5);
	AssertTrue("1 min left", Staged_WarnMark(21540, 10800, 5) == 1);
	AssertTrue("last mark only once", Staged_WarnMark(21570, 10800, 1) == 0);
	AssertTrue("first check is late: still starts at 10", Staged_WarnMark(30000, 10800, 0) == 10);
}

void Test_StagedShowPause()
{
	int midnight = 1798761600; // 1 January 2027 00:00 UTC
	int first = midnight - 14 * 3600, last = midnight + 12 * 3600;
	AssertTrue("a second before the first pause", !Staged_ShowPause(first - 601));
	AssertTrue("10 min before the first show", Staged_ShowPause(first - 600));
	AssertTrue("just under 10 min after it", Staged_ShowPause(first + 599));
	AssertTrue("10 min after it", !Staged_ShowPause(first + 600));
	AssertTrue("between two shows", !Staged_ShowPause(first + 1800));
	AssertTrue("the last minutes of the old year", Staged_ShowPause(midnight - 1));
	AssertTrue("the first of the new one", Staged_ShowPause(midnight));
	AssertTrue("the last show", Staged_ShowPause(last + 599));
	AssertTrue("over", !Staged_ShowPause(last + 600));
	AssertTrue("no show an hour later", !Staged_ShowPause(last + 3600));
	AssertTrue("a full hour in July", !Staged_ShowPause(1782900000));
	AssertTrue("a year later, after the leap day of 2028", Staged_ShowPause(1861920000 - 14 * 3600));
}
