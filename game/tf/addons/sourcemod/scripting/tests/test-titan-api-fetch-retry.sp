// Tests of titan-api/fetch_retry.sp: a player whose snapshot request failed is asked for again within seconds, less and
// less often while it keeps failing. Run: game/tests/plugin-tests.sh "titan-api-fetch-retry" <out>.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <ripext>
#undef REQUIRE_PLUGIN
#include <titan/api>
#define REQUIRE_PLUGIN

#include "harness.sp"

#include "../titan-api/pure.sp"
#include "../titan-api/lanes_pure.sp"
#include "../titan-api/globals.sp"
#include "../titan-api/fetch_retry.sp"

/** Any slot: nothing here needs a real player. */
#define SLOT 3

public Plugin myinfo =
{
	name = "Titan tests: titan-api fetch retry",
	author = "Titan",
	description = "SourceMod tests of titan-api/fetch_retry.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-api-fetch-retry");
	Tests_Run("The wait doubles up to a limit", Test_Wait);
	Tests_Run("A failed request at the join is sent again soon", Test_Join);
	Tests_Run("A sooner refresh stays, a later one moves", Test_Sooner);
	Tests_Run("Some sections of a loaded player wait for the revs", Test_Partial);
	Tests_Run("An answer starts over", Test_Answer);
	Tests_End();
}

void Fresh(bool loaded, bool fromCache)
{
	FetchRetry_Reset(SLOT);
	g_iRefreshAt[SLOT] = 0;
	g_bLoaded[SLOT] = loaded;
	g_bFromCache[SLOT] = fromCache;
	g_sHotWhileFetching[SLOT][0] = '\0';
}

/** Seconds until the next request. */
int DueIn()
{
	return g_iRefreshAt[SLOT] - GetTime();
}

void Test_Wait()
{
	int about[] = { 5, 10, 20, 40, 80, 160, 160 };
	for (int fails = 0; fails < sizeof(about); fails++)
	{
		for (int i = 0; i < 50; i++)
		{
			int wait = FetchRetry_Wait(fails);
			AssertTrue("a quarter less at most", wait >= about[fails] * 3 / 4);
			AssertTrue("a quarter more at most", wait <= about[fails] * 5 / 4);
		}
	}
	AssertTrue("many failures stay at the limit", FetchRetry_Wait(1000) <= 200);
}

void Test_Join()
{
	Fresh(false, false);
	FetchRetry_OnFailed(SLOT, true, "test");
	AssertTrue("a first visit: within seconds", DueIn() >= 1 && DueIn() <= 6);

	// The copy of the last visit has the newest revs: no rev would ask again.
	Fresh(true, true);
	FetchRetry_OnFailed(SLOT, true, "test");
	AssertTrue("the saved copy: within seconds", DueIn() >= 1 && DueIn() <= 6);

	// Some sections were asked for before the player had live data.
	Fresh(true, true);
	FetchRetry_OnFailed(SLOT, false, "test");
	AssertTrue("everything is still missing", DueIn() >= 1 && DueIn() <= 6);
}

void Test_Sooner()
{
	Fresh(true, true);
	int soon = GetTime() + 1;
	g_iRefreshAt[SLOT] = soon;
	FetchRetry_OnFailed(SLOT, true, "test");
	AssertEq("a refresh that is due sooner stays", g_iRefreshAt[SLOT], soon);

	Fresh(true, true);
	g_iRefreshAt[SLOT] = GetTime() + 600;
	FetchRetry_OnFailed(SLOT, true, "test");
	AssertTrue("the 10 min refresh moves forward", DueIn() <= 6);

	Fresh(true, true);
	g_iRefreshAt[SLOT] = GetTime() - 30;
	FetchRetry_OnFailed(SLOT, true, "test");
	AssertTrue("an overdue one gets a new moment", DueIn() >= 1);
}

void Test_Partial()
{
	Fresh(true, false);
	FetchRetry_OnFailed(SLOT, false, "test");
	AssertEq("the next revs ask for them", g_iRefreshAt[SLOT], 0);

	strcopy(g_sHotWhileFetching[SLOT], sizeof(g_sHotWhileFetching[]), "*");
	FetchRetry_OnFailed(SLOT, false, "test");
	AssertTrue("what waited for the answer is asked for", DueIn() >= 1 && DueIn() <= 6);
}

void Test_Answer()
{
	Fresh(true, true);
	for (int i = 0; i < 6; i++)
	{
		g_iRefreshAt[SLOT] = 0;
		FetchRetry_OnFailed(SLOT, true, "test");
	}
	AssertTrue("the sixth wait is long", DueIn() >= 100);
	FetchRetry_OnAnswer(SLOT);
	g_iRefreshAt[SLOT] = 0;
	FetchRetry_OnFailed(SLOT, true, "test");
	AssertTrue("after an answer it is short again", DueIn() <= 6);
}
