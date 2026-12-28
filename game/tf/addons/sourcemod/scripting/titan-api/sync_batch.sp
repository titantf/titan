// titan-api: picks the rows that are ready and sends them as one batch (§4.3). The answer: sync.sp.

static char s_RowPayload[PAYLOAD_BUF];

/** Rows of `lane` that wait for an answer. */
int Lanes_InFlight(int lane)
{
	return g_bInFlight[lane] ? g_InFlightSeqs[lane].Length : 0;
}

/** Rows of `chain` are on their way in `lane`: the next ones wait for their answer, so the order holds. */
static bool Lanes_ChainBusy(int lane, const char[] chain)
{
	bool sent;
	return g_bInFlight[lane] && g_InFlightChains[lane].GetValue(chain, sent);
}

/** Send what may go, in each lane that is free. */
void Sync_TryFlush(bool force)
{
	Sync_FlushPress();
	Sync_FlushMain(force);
}

/** Players' own actions leave at once, whatever the other lane does. */
void Sync_FlushPress()
{
	if (g_bPressLane && !g_bInFlight[LANE_PRESS] && g_State == TitanApi_Online && Config_IsUsable())
	{
		Sync_SendBatch(LANE_PRESS, false);
	}
}

public void Frame_FlushPress(any unused)
{
	Sync_FlushPress();
}

/** Flush when: a fresh immediate row is ready, ≥ 25 rows are ready, the oldest is ≥ 5 s old, or forced. */
static void Sync_FlushMain(bool force)
{
	if (g_bInFlight[LANE_MAIN] || g_State != TitanApi_Online || !Config_IsUsable())
	{
		return;
	}
	char where[LANES_WHERE_LEN], sql[LANES_WHERE_LEN + 256];
	Lanes_Where(LANE_MAIN, g_bPressLane, g_bInFlight[LANE_PRESS], where, sizeof(where));
	Format(sql, sizeof(sql), "SELECT COUNT(*), IFNULL(MIN(o.occurred_at), 0), IFNULL(MAX(o.immediate * (o.attempts = 0)), 0) FROM outbox o LEFT JOIN player_chain c ON c.steamid = o.chain WHERE %s", where);
	DBStatement stmt = Store_Prepare(sql);
	if (stmt == null)
	{
		return;
	}
	int now = TitanAPI_NowInternal();
	SQL_BindParamInt(stmt, 0, now);
	int ready = 0, oldest = 0, immediate = 0;
	if (Store_Exec(stmt) && SQL_FetchRow(stmt))
	{
		ready = SQL_FetchInt(stmt, 0);
		oldest = SQL_FetchInt(stmt, 1);
		immediate = SQL_FetchInt(stmt, 2);
	}
	delete stmt;
	if (ready == 0)
	{
		g_bFlushRequested = false;
		g_bUrgent = false;
		return;
	}
	if (force || g_bUrgent || g_bFlushRequested || immediate > 0 || ready >= FLUSH_READY_ROWS
		|| now - oldest >= g_iFlushIntervalSec)
	{
		// With one lane a player's action travels without the backlog of the others
		// (counters, chat): the server answers a small batch sooner. Every other batch
		// is a full one, so the backlog never starves.
		static bool s_LastUrgentOnly;
		bool urgentOnly = !g_bPressLane && immediate > 0 && !force && !s_LastUrgentOnly;
		s_LastUrgentOnly = urgentOnly;
		if (!urgentOnly)
		{
			g_bFlushRequested = false;
		}
		g_bUrgent = false;
		Sync_SendBatch(LANE_MAIN, urgentOnly);
	}
}

/** `urgentOnly`: only the chains with an immediate row (their earlier rows come along, in order). */
static void Sync_SendBatch(int lane, bool urgentOnly)
{
	int other = LANES - 1 - lane;
	char where[LANES_WHERE_LEN], sql[LANES_WHERE_LEN + 640];
	Lanes_Where(lane, g_bPressLane, g_bInFlight[LANE_PRESS], where, sizeof(where));
	Format(sql, sizeof(sql),
		"SELECT o.seq, o.type, o.steamid, o.session_id, o.prev_seq, o.payload, o.occurred_at, o.v, length(o.payload), o.chain FROM outbox o LEFT JOIN player_chain c ON c.steamid = o.chain WHERE %s%s ORDER BY EXISTS (SELECT 1 FROM outbox i WHERE i.chain = o.chain AND i.immediate = 1 AND i.attempts = 0) DESC, o.seq ASC LIMIT ?",
		where, urgentOnly ? " AND EXISTS (SELECT 1 FROM outbox i WHERE i.chain = o.chain AND i.immediate = 1)" : "");
	DBStatement stmt = Store_Prepare(sql);
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamInt(stmt, 0, TitanAPI_NowInternal());
	SQL_BindParamInt(stmt, 1, g_iMaxBatch + Lanes_InFlight(other)); // those are skipped below

	JSONArray events = new JSONArray();
	ArrayList seqs = g_InFlightSeqs[lane];
	seqs.Clear();
	g_InFlightChains[lane].Clear();
	g_FreshElsewhere[lane].Clear();
	bool full;
	int bytes = 0;
	char type[TYPE_LEN], steamid[STEAMID_LEN], session[EVENT_ID_LEN], eventId[EVENT_ID_LEN], chain[CHAIN_LEN];
	if (Store_Exec(stmt))
	{
		while (seqs.Length < g_iMaxBatch && SQL_FetchRow(stmt))
		{
			SQL_FetchString(stmt, 9, chain, sizeof(chain));
			if (Lanes_ChainBusy(other, chain))
			{
				continue;
			}
			int size = SQL_FetchInt(stmt, 8) + ROW_OVERHEAD_BYTES;
			if (seqs.Length > 0 && bytes + size > MAX_BATCH_BYTES)
			{
				full = true;
				break;
			}
			int seq = SQL_FetchInt(stmt, 0);
			SQL_FetchString(stmt, 1, type, sizeof(type));
			SQL_FetchString(stmt, 2, steamid, sizeof(steamid));
			SQL_FetchString(stmt, 3, session, sizeof(session));
			int prev = SQL_FetchInt(stmt, 4);
			SQL_FetchString(stmt, 5, s_RowPayload, sizeof(s_RowPayload));
			int occurredAt = SQL_FetchInt(stmt, 6);
			int v = SQL_FetchInt(stmt, 7);

			JSONObject payload = JSONObject.FromString(s_RowPayload);
			if (payload == null)
			{
				continue;
			}
			JSONObject ev = new JSONObject();
			MakeEventId(seq, eventId, sizeof(eventId));
			ev.SetString("id", eventId);
			ev.SetInt("seq", seq);
			if (prev > 0)
			{
				ev.SetInt("prevSeq", prev);
			}
			else
			{
				ev.SetNull("prevSeq");
			}
			if (session[0] != '\0')
			{
				ev.SetString("sessionId", session);
			}
			else
			{
				ev.SetNull("sessionId");
			}
			ev.SetString("type", type);
			if (steamid[0] != '\0')
			{
				ev.SetString("steamId", steamid);
			}
			else
			{
				ev.SetNull("steamId");
			}
			ev.SetInt("occurredAt", occurredAt);
			ev.SetInt("v", v < 1 ? 1 : v);
			ev.Set("payload", payload);
			delete payload; // ripext adds a reference; we still own ours (§4.7)
			events.Push(ev);
			delete ev;
			seqs.Push(seq);
			g_InFlightChains[lane].SetValue(chain, true);
			bytes += size;
		}
	}
	delete stmt;
	if (lane == LANE_MAIN)
	{
		g_bLastBatchFull = full || seqs.Length >= g_iMaxBatch;
	}
	if (seqs.Length == 0)
	{
		delete events;
		return;
	}

	// Mark the rows as (possibly) sent: they may no longer be compacted, re-stamped or dropped.
	Store_Begin();
	DBStatement mark = Store_Prepare("UPDATE outbox SET attempts = attempts + 1 WHERE seq = ?");
	if (mark != null)
	{
		for (int i = 0; i < seqs.Length; i++)
		{
			SQL_BindParamInt(mark, 0, seqs.Get(i));
			Store_Exec(mark);
			Wait_OnSent(seqs.Get(i));
		}
		delete mark;
	}
	Store_Commit();

	JSONObject server = new JSONObject();
	server.SetString("installId", g_sInstallId);
	server.SetString("bootId", g_sBootId);
	server.SetString("pluginVersion", TITAN_VERSION);
	server.SetString("map", g_sMap);
	JSONObject body = new JSONObject();
	body.Set("server", server);
	body.Set("events", events);
	if (lane == LANE_PRESS)
	{
		body.SetString("lane", "press");
	}
	delete server;
	delete events;

	char url[URL_LEN];
	Config_Url("/events:batch", url, sizeof(url));
	HTTPRequest request = new HTTPRequest(url);
	Config_Authorize(request);
	g_iInFlightTimeout[lane] = Sync_Timeout();
	request.Timeout = g_iInFlightTimeout[lane];
	g_bInFlight[lane] = true;
	g_iInFlightSince[lane] = GetTime();
	request.Post(body, OnBatchResponse, ++g_iRequestSerial[lane] * LANES + lane);
	delete body;
}
