// titan-api: a snapshot request that failed is sent again soon. A timeout, a
// network error or a 5xx answer brings nothing, and nothing else asks again for a
// player whose saved revs are the newest ones: no rev is higher then. The player
// waited for the 10 min refresh, without the rules that only a live answer has
// (quests, challenges and contracts do not count without them).
//
// The new request takes the place of the next spread refresh (g_iRefreshAt), so
// it only goes out while the breaker is closed, and after an outage it is spread
// with all others (Players_RefreshAllSpread). It waits about 5 s, then 10, 20,
// 40, 80 and at most 160 s: a slow API does not get more requests because it is slow.

#define FETCH_RETRY_SECONDS 5
#define FETCH_RETRY_CAP 160

/** GetTime() of the first failed request since the last whole answer; 0 = none failed. */
static int s_iFetchFailedAt[MAXPLAYERS + 1];
static int s_iFetchFails[MAXPLAYERS + 1];

void FetchRetry_Reset(int client)
{
	s_iFetchFailedAt[client] = 0;
	s_iFetchFails[client] = 0;
}

/**
 * Seconds until the next request after `fails` earlier failures, each a quarter
 * more or less, so that the players of one slow moment do not ask together.
 */
int FetchRetry_Wait(int fails)
{
	int wait = FETCH_RETRY_SECONDS;
	for (int i = 0; i < fails && wait < FETCH_RETRY_CAP; i++)
	{
		wait *= 2;
	}
	return wait * 3 / 4 + GetRandomInt(0, wait / 2);
}

/**
 * A snapshot request failed. A failed request for some sections of a player who
 * has live data needs nothing here: the next revs or missing.sp ask for them
 * again. Except when something waited for its answer (g_sHotWhileFetching).
 */
void FetchRetry_OnFailed(int client, bool full, const char[] why)
{
	bool live = g_bLoaded[client] && !g_bFromCache[client];
	if (!full && live && g_sHotWhileFetching[client][0] == '\0')
	{
		return;
	}
	int now = GetTime();
	int wait = FetchRetry_Wait(s_iFetchFails[client]);
	s_iFetchFails[client]++;
	if (s_iFetchFailedAt[client] == 0)
	{
		s_iFetchFailedAt[client] = now;
		// Once per player until the data came, and no player in the line.
		LogMessage("%s a player's data did not come (%s), asked for again in %d s", PLUGIN_TAG, why, wait);
	}
	if (g_iRefreshAt[client] <= now || now + wait < g_iRefreshAt[client])
	{
		g_iRefreshAt[client] = now + wait;
	}
}

/** A request for everything was answered. */
void FetchRetry_OnAnswer(int client)
{
	if (s_iFetchFailedAt[client] > 0)
	{
		LogMessage("%s a player's data came after %d s and %d failed requests", PLUGIN_TAG,
			GetTime() - s_iFetchFailedAt[client], s_iFetchFails[client]);
	}
	FetchRetry_Reset(client);
}
