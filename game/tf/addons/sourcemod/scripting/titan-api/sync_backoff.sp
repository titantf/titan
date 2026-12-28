// titan-api: when each player's chain may be sent again (§4.3), in `player_chain`.

/** Back off every chain that had rows in the failed batch of `lane` (once per chain). */
void Sync_BackoffBatch(int lane, int retryAfter)
{
	if (g_InFlightSeqs[lane].Length == 0)
	{
		return;
	}
	StringMap done = new StringMap();
	Store_Begin();
	for (int i = 0; i < g_InFlightSeqs[lane].Length; i++)
	{
		DBStatement stmt = Store_Prepare("SELECT chain FROM outbox WHERE seq = ?");
		if (stmt == null)
		{
			continue;
		}
		SQL_BindParamInt(stmt, 0, g_InFlightSeqs[lane].Get(i));
		char chain[CHAIN_LEN];
		bool found = Store_Exec(stmt) && SQL_FetchRow(stmt);
		if (found)
		{
			SQL_FetchString(stmt, 0, chain, sizeof(chain));
		}
		delete stmt;
		if (found && done.SetValue(chain, true, false))
		{
			Sync_BackoffChain(chain, retryAfter);
		}
	}
	Store_Commit();
	delete done;
	g_InFlightSeqs[lane].Clear();
}

void Sync_BackoffChain(const char[] steamid, int retryAfter)
{
	int attempts = Store_QueryInt("SELECT attempts FROM player_chain WHERE steamid = ?", steamid, 0);
	int delay = BackoffSeconds(attempts);
	if (delay > 2 && steamid[0] != '\0' && Wait_HasSteamId(steamid))
	{
		delay = GetRandomInt(1, 2); // the player is looking at the wait line
	}
	if (retryAfter > delay)
	{
		delay = retryAfter;
	}
	DBStatement stmt = Store_Prepare("INSERT INTO player_chain (steamid, last_seq, attempts, next_try_at) VALUES (?, 0, 1, ?) ON CONFLICT(steamid) DO UPDATE SET attempts = attempts + 1, next_try_at = excluded.next_try_at");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamString(stmt, 0, steamid, false);
	SQL_BindParamInt(stmt, 1, TitanAPI_NowInternal() + delay);
	Store_Exec(stmt);
	delete stmt;
}

void Sync_DeferChain(const char[] steamid, int retryAfter)
{
	DBStatement stmt = Store_Prepare("INSERT INTO player_chain (steamid, last_seq, attempts, next_try_at) VALUES (?, 0, 0, ?) ON CONFLICT(steamid) DO UPDATE SET next_try_at = MAX(player_chain.next_try_at, excluded.next_try_at)");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamString(stmt, 0, steamid, false);
	SQL_BindParamInt(stmt, 1, TitanAPI_NowInternal() + retryAfter);
	Store_Exec(stmt);
	delete stmt;
}

void Sync_ResetChain(const char[] steamid)
{
	DBStatement stmt = Store_Prepare("UPDATE player_chain SET attempts = 0, next_try_at = 0 WHERE steamid = ? AND attempts > 0");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamString(stmt, 0, steamid, false);
	Store_Exec(stmt);
	delete stmt;
}
