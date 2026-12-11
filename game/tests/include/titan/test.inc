// Live test helpers (docs/game/LIVE-TESTS.md). Only test builds include this:
// the titan-livetest driver and the `#if defined TITAN_LIVETEST` suites inside
// the titan plugins (compile.sh --define TITAN_LIVETEST --include game/tests/include).
// Release builds never see it.
//
// Every check prints one console line that scripts/game/live/report.ts reads
// from console.log (the server runs with -condebug):
//   [TITAN TEST] PASS <suite>: <check>
//   [TITAN TEST] FAIL <suite>: <check> (<detail>)
//   [TITAN TEST] DONE <suite> checks=<n> failed=<n>
// One suite runs at a time per plugin; Begin starts it, End closes it.

#if defined _titan_test_included
 #endinput
#endif
#define _titan_test_included

#define TITAN_TEST_TAG "[TITAN TEST]"

static char s_sTestSuite[64];
static int s_iTestChecks;
static int s_iTestFailed;

stock void TitanTest_Begin(const char[] suite)
{
	strcopy(s_sTestSuite, sizeof(s_sTestSuite), suite);
	s_iTestChecks = 0;
	s_iTestFailed = 0;
	PrintToServer("%s BEGIN %s", TITAN_TEST_TAG, s_sTestSuite);
}

stock bool TitanTest_Running()
{
	return s_sTestSuite[0] != '\0';
}

static void TitanTest_Record(bool ok, const char[] name, const char[] detail)
{
	s_iTestChecks++;
	if (ok)
	{
		PrintToServer("%s PASS %s: %s", TITAN_TEST_TAG, s_sTestSuite, name);
		return;
	}
	s_iTestFailed++;
	if (detail[0] != '\0')
	{
		PrintToServer("%s FAIL %s: %s (%s)", TITAN_TEST_TAG, s_sTestSuite, name, detail);
	}
	else
	{
		PrintToServer("%s FAIL %s: %s", TITAN_TEST_TAG, s_sTestSuite, name);
	}
}

/** One check; the name is a format string. Returns ok. */
stock bool TitanTest_Check(bool ok, const char[] fmt, any ...)
{
	char name[256];
	VFormat(name, sizeof(name), fmt, 3);
	TitanTest_Record(ok, name, "");
	return ok;
}

/** A failed check with a reason (the name is a format string). */
stock void TitanTest_Fail(const char[] reason, const char[] fmt, any ...)
{
	char name[256];
	VFormat(name, sizeof(name), fmt, 3);
	TitanTest_Record(false, name, reason);
}

/** actual == expected; the failure line shows both. */
stock bool TitanTest_Equal(int actual, int expected, const char[] fmt, any ...)
{
	char name[256], detail[64];
	VFormat(name, sizeof(name), fmt, 4);
	if (actual != expected)
	{
		FormatEx(detail, sizeof(detail), "got %d, want %d", actual, expected);
	}
	TitanTest_Record(actual == expected, name, detail);
	return actual == expected;
}

stock void TitanTest_End()
{
	PrintToServer("%s DONE %s checks=%d failed=%d", TITAN_TEST_TAG, s_sTestSuite, s_iTestChecks, s_iTestFailed);
	s_sTestSuite[0] = '\0';
}
