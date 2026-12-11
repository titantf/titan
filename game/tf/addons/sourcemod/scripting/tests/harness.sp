// Shared harness of the SourceMod test plugins (tests/test-<plugin>.sp), run by
// `bun run game:test:sm` (scripts/game/sm-test.ts) inside a real TF2 server.
//
// Assertions come from SourceMod's testing.inc (AssertEq, AssertStrEq, ...):
// each prints "[n] <case>: ... OK" or "[n] <case> FAIL: ..." and throws on a
// failure. Every case runs through Call_StartFunction, so a failing case is
// reported ("Exception reported") and the next case still runs. The plugin
// ends with the marker "TITAN-TESTS DONE <plugin> <cases> <failed>"; the runner
// waits for it and fails on any FAIL line, failed case or plugin error.

#include <testing>

static char s_sPlugin[64];
static int s_iCases;
static int s_iFailed;

void Tests_Begin(const char[] plugin)
{
	strcopy(s_sPlugin, sizeof(s_sPlugin), plugin);
	s_iCases = 0;
	s_iFailed = 0;
	PrintToServer("TITAN-TESTS BEGIN %s", s_sPlugin);
}

/** Run one case (a function without parameters) under its name. */
void Tests_Run(const char[] name, Function fn)
{
	s_iCases++;
	SetTestContext(name);
	Call_StartFunction(null, fn);
	int error = Call_Finish();
	if (error != SP_ERROR_NONE)
	{
		s_iFailed++;
		PrintToServer("TITAN-TESTS CASE FAIL %s %s (error %d)", s_sPlugin, name, error);
	}
}

void Tests_End()
{
	PrintToServer("TITAN-TESTS DONE %s %d %d", s_sPlugin, s_iCases, s_iFailed);
}
