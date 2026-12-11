// titan-api: event creation (§4.2), the durable outbox and its caps (§4.1).
//
// Every event is written to SQLite BEFORE anything is sent, in one synchronous
// transaction with its per-player chain link (`prev_seq`). Its id is
// '<installId>:<seq>' (seq = SQLite AUTOINCREMENT) and is never re-used.

static char s_Payload[PAYLOAD_BUF];

/* ------------------------------- type table -------------------------------- */

/**
 * Class / immediacy / scope of a type from the bootstrap catalogue (§10.3).
 * Before the first bootstrap (empty table) every grammatical type is accepted
 * and the server answers UNKNOWN_TYPE for mistakes.
 */
bool Types_Lookup(const char[] type, char[] cls, int clsLen, bool &immediate, bool &serverScoped, int &v)
{
	cls[0] = '\0';
	immediate = false;
	serverScoped = false;
	v = 1;
	if (g_Types.Size == 0)
	{
		return true;
	}
	char entry[96];
	if (!g_Types.GetString(type, entry, sizeof(entry)))
	{
		return false;
	}
	Types_ParseEntry(entry, cls, clsLen, immediate, serverScoped, v);
	return true;
}

/* -------------------------------- inserts ---------------------------------- */

/** Insert one row and advance its chain. Call inside Store_Begin/Commit. Returns seq (0 on error). */
int Outbox_Insert(const char[] steamid, const char[] sessionId, const char[] type, const char[] cls,
	const char[] payload, int v, int occurredAt, bool immediate)
{
	char chain[CHAIN_LEN];
	Outbox_ChainKey(steamid, type, chain, sizeof(chain));
	// Link to the chain head only while it is still queued: once every earlier row of
	// the chain got a terminal answer (and was deleted), there is nothing to order
	// against, and a head the server forgot (GameEvent TTL) must not cause a GAP.
	int prev = Store_QueryInt("SELECT c.last_seq FROM player_chain c JOIN outbox o ON o.seq = c.last_seq WHERE c.steamid = ?", chain, 0);
	DBStatement stmt = Store_Prepare("INSERT INTO outbox (type, class, steamid, session_id, prev_seq, payload, v, occurred_at, deadline_at, immediate, chain) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
	if (stmt == null)
	{
		return 0;
	}
	SQL_BindParamString(stmt, 0, type, false);
	SQL_BindParamString(stmt, 1, cls, false);
	SQL_BindParamString(stmt, 2, steamid, false);
	SQL_BindParamString(stmt, 3, sessionId, false);
	SQL_BindParamInt(stmt, 4, prev);
	SQL_BindParamString(stmt, 5, payload, false);
	SQL_BindParamInt(stmt, 6, v);
	SQL_BindParamInt(stmt, 7, occurredAt);
	SQL_BindParamInt(stmt, 8, immediate ? occurredAt + IMMEDIATE_DEADLINE_SECONDS : 0);
	SQL_BindParamInt(stmt, 9, immediate ? 1 : 0);
	SQL_BindParamString(stmt, 10, chain, false);
	int seq = 0;
	if (Store_Exec(stmt))
	{
		seq = SQL_GetInsertId(stmt);
	}
	delete stmt;
	if (seq <= 0)
	{
		return 0;
	}
	stmt = Store_Prepare("INSERT INTO player_chain (steamid, last_seq) VALUES (?, ?) ON CONFLICT(steamid) DO UPDATE SET last_seq = excluded.last_seq");
	if (stmt != null)
	{
		SQL_BindParamString(stmt, 0, chain, false);
		SQL_BindParamInt(stmt, 1, seq);
		Store_Exec(stmt);
		delete stmt;
	}
	g_iOutboxCount++;
	return seq;
}

void Outbox_SetPayload(int seq, const char[] payload, const char[] sessionId)
{
	DBStatement stmt = Store_Prepare("UPDATE outbox SET payload = ?, session_id = ? WHERE seq = ?");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamString(stmt, 0, payload, false);
	SQL_BindParamString(stmt, 1, sessionId, false);
	SQL_BindParamInt(stmt, 2, seq);
	Store_Exec(stmt);
	delete stmt;
}

/** Acked by the server (applied/duplicate/rejected/expired): delete; rejected/expired go to dead_letter first. */
void Outbox_Ack(int seq, const char[] status, const char[] code)
{
	if (!StrEqual(status, "applied") && !StrEqual(status, "duplicate"))
	{
		Outbox_CopyToDeadLetter(seq, status, code);
	}
	DBStatement stmt = Store_Prepare("DELETE FROM outbox WHERE seq = ?");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamInt(stmt, 0, seq);
	if (Store_Exec(stmt) && SQL_GetAffectedRows(stmt) > 0)
	{
		g_iOutboxCount--;
	}
	delete stmt;
}

static void Outbox_CopyToDeadLetter(int seq, const char[] status, const char[] code)
{
	DBStatement stmt = Store_Prepare("INSERT OR REPLACE INTO dead_letter (seq, type, steamid, payload, status, code, at) SELECT seq, type, steamid, payload, ?, ?, ? FROM outbox WHERE seq = ?");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamString(stmt, 0, status, false);
	SQL_BindParamString(stmt, 1, code, false);
	SQL_BindParamInt(stmt, 2, GetTime());
	SQL_BindParamInt(stmt, 3, seq);
	Store_Exec(stmt);
	delete stmt;
}

/**
 * Drop a NEVER-SENT row locally (deadline, max age, overflow): dead_letter,
 * relink the chain in the same transaction, delete. Caller fires the result.
 */
void Outbox_DropUnsent(int seq, const char[] status, const char[] code)
{
	Store_Begin();
	int prev = Store_QueryIntBySeq("SELECT prev_seq FROM outbox WHERE seq = ?", seq);
	Outbox_CopyToDeadLetter(seq, status, code);
	DBStatement stmt = Store_Prepare("UPDATE outbox SET prev_seq = ? WHERE prev_seq = ?");
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, prev);
		SQL_BindParamInt(stmt, 1, seq);
		Store_Exec(stmt);
		delete stmt;
	}
	stmt = Store_Prepare("UPDATE player_chain SET last_seq = ? WHERE last_seq = ?");
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, prev);
		SQL_BindParamInt(stmt, 1, seq);
		Store_Exec(stmt);
		delete stmt;
	}
	stmt = Store_Prepare("DELETE FROM outbox WHERE seq = ? AND attempts = 0");
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, seq);
		if (Store_Exec(stmt) && SQL_GetAffectedRows(stmt) > 0)
		{
			g_iOutboxCount--;
		}
		delete stmt;
	}
	Store_Commit();
}

int Store_QueryIntBySeq(const char[] sql, int seq)
{
	DBStatement stmt = Store_Prepare(sql);
	if (stmt == null)
	{
		return 0;
	}
	SQL_BindParamInt(stmt, 0, seq);
	int value = 0;
	if (Store_Exec(stmt) && SQL_FetchRow(stmt))
	{
		value = SQL_FetchInt(stmt, 0);
	}
	delete stmt;
	return value;
}

/* ------------------------------- callbacks --------------------------------- */

void Callbacks_Add(const char[] eventId, Handle plugin, Function fn, any data)
{
	PrivateForward fwd = new PrivateForward(ET_Ignore, Param_Cell, Param_String, Param_String, Param_Cell, Param_Cell);
	fwd.AddFunction(plugin, fn);
	DataPack pack = new DataPack();
	pack.WriteCell(fwd);
	pack.WriteCell(data);
	g_Callbacks.SetValue(eventId, pack);
}

/** Fire and forget a per-call callback (dropped when its plugin was unloaded). */
void Callbacks_Fire(const char[] eventId, TitanEventStatus status, const char[] code, JSONObject result)
{
	DataPack pack;
	if (!g_Callbacks.GetValue(eventId, pack))
	{
		return;
	}
	g_Callbacks.Remove(eventId);
	pack.Reset();
	PrivateForward fwd = view_as<PrivateForward>(pack.ReadCell());
	any data = pack.ReadCell();
	delete pack;
	if (fwd.FunctionCount > 0)
	{
		Call_StartForward(fwd);
		Call_PushCell(status);
		Call_PushString(eventId);
		Call_PushString(code);
		Call_PushCell(result);
		Call_PushCell(data);
		Call_Finish();
	}
	delete fwd;
}

/** Persistent forward + per-call callback for one event outcome. */
void Results_Dispatch(const char[] eventId, const char[] type, const char[] steamid,
	TitanEventStatus status, const char[] code, JSONObject result)
{
	Call_StartForward(g_fwdEventResult);
	Call_PushString(eventId);
	Call_PushString(type);
	Call_PushString(steamid);
	Call_PushCell(status);
	Call_PushString(code);
	Call_PushCell(result);
	Call_Finish();
	if (status != TitanEvent_Retry)
	{
		if (StrEqual(type, "counters.delta"))
		{
			int client = Players_FindBySteamId(steamid);
			if (client > 0)
			{
				Counters_SettleInFlight(client, SeqFromEventId(eventId));
			}
		}
		Callbacks_Fire(eventId, status, code, result);
	}
}

/* --------------------------------- emit ------------------------------------ */

/**
 * TitanAPI_Emit*: validate, lazily start the session, insert row + chain link in
 * one SQLite transaction, register the callback, wake the worker for immediate rows.
 */
bool Outbox_Emit(int client, const char[] type, JSONObject payload, TitanEmitFlags flags,
	char[] idOut, int idLen, Handle plugin = null, Function fn = INVALID_FUNCTION, any data = 0)
{
	if (idLen > 0)
	{
		idOut[0] = '\0';
	}
	if (!IsValidEventType(type))
	{
		LogError("%s invalid event type \"%s\"", PLUGIN_TAG, type);
		return false;
	}
	char cls[24];
	bool typeImmediate, serverScoped;
	int v;
	if (!Types_Lookup(type, cls, sizeof(cls), typeImmediate, serverScoped, v))
	{
		LogError("%s unknown event type \"%s\" (not in the bootstrap catalogue)", PLUGIN_TAG, type);
		return false;
	}
	bool wantServerScoped = (flags & TitanEmit_ServerScoped) != TitanEmit_Default;
	if (wantServerScoped != (client == 0) || (g_Types.Size > 0 && serverScoped != wantServerScoped))
	{
		LogError("%s %s: server-scoped events need client 0 and TitanEmit_ServerScoped", PLUGIN_TAG, type);
		return false;
	}
	if (client != 0 && !IsHumanClient(client))
	{
		return false;
	}
	bool immediate = (flags & TitanEmit_Immediate) != TitanEmit_Default || typeImmediate;
	bool failIfOffline = (flags & TitanEmit_FailIfOffline) != TitanEmit_Default;

	// Offline: the breaker is open, or the lane request has hung for a while
	// (the breaker needs two timeouts to open; an action must not wait on it).
	if (failIfOffline && (g_State == TitanApi_Degraded || g_State == TitanApi_Misconfigured || Sync_LaneStalled()))
	{
		if (plugin != null && fn != INVALID_FUNCTION)
		{
			PrivateForward fwd = new PrivateForward(ET_Ignore, Param_Cell, Param_String, Param_String, Param_Cell, Param_Cell);
			fwd.AddFunction(plugin, fn);
			Call_StartForward(fwd);
			Call_PushCell(TitanEvent_Offline);
			Call_PushString("");
			Call_PushString("OFFLINE");
			Call_PushCell(view_as<JSONObject>(null));
			Call_PushCell(data);
			Call_Finish();
			delete fwd;
		}
		return false;
	}

	if (payload == null)
	{
		strcopy(s_Payload, sizeof(s_Payload), "{}");
	}
	else if (!payload.ToString(s_Payload, sizeof(s_Payload), JSON_COMPACT | JSON_SORT_KEYS)
		|| strlen(s_Payload) > MAX_PAYLOAD_BYTES)
	{
		LogError("%s %s: payload larger than %d bytes", PLUGIN_TAG, type, MAX_PAYLOAD_BYTES);
		return false;
	}

	// Hard cap: droppable classes fail fast once the outbox is full (counters
	// are merged by Outbox_Compact; value/session rows are never refused).
	if (g_iOutboxCount >= OUTBOX_MAX_ROWS && (StrEqual(cls, "social") || StrEqual(cls, "settings")
		|| StrEqual(cls, "debug") || cls[0] == '\0'))
	{
		static int s_LastOverflowLog;
		if (GetTime() - s_LastOverflowLog >= 60)
		{
			s_LastOverflowLog = GetTime();
			LogError("%s outbox full (%d rows): %s events fail fast", PLUGIN_TAG, g_iOutboxCount, cls[0] != '\0' ? cls : "unclassified");
		}
		return false;
	}

	Store_Begin();
	if (client != 0 && !Players_EnsureSession(client))
	{
		Store_Rollback();
		return false;
	}
	int seq = Outbox_Insert(client == 0 ? "" : g_sSteamId[client], client == 0 ? "" : g_sSessionId[client],
		type, cls, s_Payload, v, TitanAPI_NowInternal(), immediate);
	if (seq <= 0)
	{
		Store_Rollback();
		return false;
	}
	if (!Store_Commit())
	{
		// Nothing was durably queued (disk full, I/O, lock): never hand out an
		// id, register a callback or report success for it.
		g_iOutboxCount--;
		LogError("%s %s: the local outbox could not commit the event", PLUGIN_TAG, type);
		return false;
	}

	char eventId[EVENT_ID_LEN];
	MakeEventId(seq, eventId, sizeof(eventId));
	if (idLen > 0)
	{
		strcopy(idOut, idLen, eventId);
	}
	if (plugin != null && fn != INVALID_FUNCTION)
	{
		Callbacks_Add(eventId, plugin, fn, data);
	}
	if (immediate)
	{
		g_bUrgent = true;
		RequestFrame(Frame_Flush);
	}
	return true;
}

public void Frame_Flush(any unused)
{
	Sync_TryFlush(false);
}

/* ------------------------------ housekeeping ------------------------------- */

/** Never-sent immediate rows past their deadline → Expired; never-sent non-value rows past max_age → Dropped. */
void Outbox_ExpireUnsent()
{
	int now = TitanAPI_NowInternal();
	DBStatement stmt = Store_Prepare("SELECT seq, type, steamid, deadline_at FROM outbox WHERE attempts = 0 AND ((deadline_at > 0 AND deadline_at < ?) OR (class != 'value' AND occurred_at + max_age < ?)) ORDER BY seq LIMIT 200");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamInt(stmt, 0, now);
	SQL_BindParamInt(stmt, 1, now);
	ArrayList seqs = new ArrayList();
	ArrayList types = new ArrayList(ByteCountToCells(TYPE_LEN));
	ArrayList steamids = new ArrayList(ByteCountToCells(STEAMID_LEN));
	ArrayList expired = new ArrayList();
	if (Store_Exec(stmt))
	{
		char type[TYPE_LEN], steamid[STEAMID_LEN];
		while (SQL_FetchRow(stmt))
		{
			seqs.Push(SQL_FetchInt(stmt, 0));
			SQL_FetchString(stmt, 1, type, sizeof(type));
			SQL_FetchString(stmt, 2, steamid, sizeof(steamid));
			types.PushString(type);
			steamids.PushString(steamid);
			int deadline = SQL_FetchInt(stmt, 3);
			expired.Push(deadline > 0 && deadline < now);
		}
	}
	delete stmt;
	char eventId[EVENT_ID_LEN], type[TYPE_LEN], steamid[STEAMID_LEN];
	for (int i = 0; i < seqs.Length; i++)
	{
		int seq = seqs.Get(i);
		bool isExpired = expired.Get(i);
		Outbox_DropUnsent(seq, isExpired ? "expired" : "dropped", isExpired ? "DEADLINE" : "MAX_AGE");
		MakeEventId(seq, eventId, sizeof(eventId));
		types.GetString(i, type, sizeof(type));
		steamids.GetString(i, steamid, sizeof(steamid));
		Results_Dispatch(eventId, type, steamid, isExpired ? TitanEvent_Expired : TitanEvent_Dropped,
			isExpired ? "DEADLINE" : "MAX_AGE", null);
	}
	delete seqs;
	delete types;
	delete steamids;
	delete expired;
}

/**
 * While not Online (Degraded, Misconfigured, Starting) and above 10 000 rows:
 * merge each session's NEVER-SENT counters.delta rows into its NEWEST one
 * (deltas summed per key, from = min, to = max; the newest row's occurredAt
 * covers every merged window, so the server credits the whole span); then,
 * only if still above the cap, drop never-sent social and settings rows
 * (§4.1). Rows that may have reached the server are never touched.
 */
void Outbox_Compact()
{
	if (g_iOutboxCount <= OUTBOX_COMPACT_ABOVE || g_State == TitanApi_Online)
	{
		return;
	}
	static int s_LastBacklogLog;
	if (GetTime() - s_LastBacklogLog >= 300)
	{
		s_LastBacklogLog = GetTime();
		LogError("%s outbox backlog: %d rows queued while the API is not online (see sm_titanapi_status)", PLUGIN_TAG, g_iOutboxCount);
	}
	DBStatement stmt = Store_Prepare("SELECT steamid, session_id FROM outbox WHERE type = 'counters.delta' AND attempts = 0 GROUP BY steamid, session_id HAVING COUNT(*) > 1 LIMIT 50");
	if (stmt == null)
	{
		return;
	}
	ArrayList players = new ArrayList(ByteCountToCells(STEAMID_LEN));
	ArrayList sessions = new ArrayList(ByteCountToCells(EVENT_ID_LEN));
	if (Store_Exec(stmt))
	{
		char steamid[STEAMID_LEN], session[EVENT_ID_LEN];
		while (SQL_FetchRow(stmt))
		{
			SQL_FetchString(stmt, 0, steamid, sizeof(steamid));
			SQL_FetchString(stmt, 1, session, sizeof(session));
			players.PushString(steamid);
			sessions.PushString(session);
		}
	}
	delete stmt;
	char steamid[STEAMID_LEN], session[EVENT_ID_LEN];
	for (int i = 0; i < players.Length; i++)
	{
		players.GetString(i, steamid, sizeof(steamid));
		sessions.GetString(i, session, sizeof(session));
		Outbox_MergeCounters(steamid, session);
	}
	delete players;
	delete sessions;

	if (g_iOutboxCount > OUTBOX_MAX_ROWS)
	{
		Outbox_DropClass("social", g_iOutboxCount - OUTBOX_MAX_ROWS);
	}
	if (g_iOutboxCount > OUTBOX_MAX_ROWS)
	{
		Outbox_DropClass("settings", g_iOutboxCount - OUTBOX_MAX_ROWS);
	}
}

static void Outbox_MergeCounters(const char[] steamid, const char[] session)
{
	DBStatement stmt = Store_Prepare("SELECT seq, payload FROM outbox WHERE type = 'counters.delta' AND attempts = 0 AND steamid = ? AND session_id = ? ORDER BY seq DESC LIMIT 200");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamString(stmt, 0, steamid, false);
	SQL_BindParamString(stmt, 1, session, false);
	StringMap sums = new StringMap();
	ArrayList keys = new ArrayList(ByteCountToCells(KEY_LEN));
	ArrayList merged = new ArrayList();
	int keep = 0, from = 0, to = 0;
	if (Store_Exec(stmt))
	{
		char key[KEY_LEN];
		while (SQL_FetchRow(stmt))
		{
			int seq = SQL_FetchInt(stmt, 0);
			SQL_FetchString(stmt, 1, s_Payload, sizeof(s_Payload));
			JSONObject p = JSONObject.FromString(s_Payload);
			if (p == null)
			{
				continue;
			}
			JSONArray list = view_as<JSONArray>(p.Get("counters"));
			if (list != null)
			{
				for (int j = 0; j < list.Length; j++)
				{
					JSONObject entry = view_as<JSONObject>(list.Get(j));
					if (entry == null)
					{
						continue;
					}
					entry.GetString("key", key, sizeof(key));
					int sum;
					if (!sums.GetValue(key, sum))
					{
						keys.PushString(key);
					}
					sums.SetValue(key, sum + entry.GetInt("delta"));
					delete entry;
				}
				delete list;
			}
			int f = p.GetInt("from"), t = p.GetInt("to");
			delete p;
			if (keep == 0)
			{
				keep = seq;
				from = f;
				to = t;
			}
			else
			{
				merged.Push(seq);
				if (f < from) { from = f; }
				if (t > to) { to = t; }
			}
		}
	}
	delete stmt;
	if (keep != 0 && merged.Length > 0 && keys.Length <= 200)
	{
		JSONObject payload = new JSONObject();
		JSONArray list = new JSONArray();
		char key[KEY_LEN];
		for (int i = 0; i < keys.Length; i++)
		{
			keys.GetString(i, key, sizeof(key));
			int sum;
			sums.GetValue(key, sum);
			if (sum == 0)
			{
				continue;
			}
			JSONObject entry = new JSONObject();
			entry.SetString("key", key);
			entry.SetInt("delta", sum);
			list.Push(entry);
			delete entry;
		}
		payload.Set("counters", list);
		delete list;
		payload.SetInt("from", from);
		payload.SetInt("to", to);
		if (payload.ToString(s_Payload, sizeof(s_Payload), JSON_COMPACT | JSON_SORT_KEYS) && strlen(s_Payload) <= MAX_PAYLOAD_BYTES)
		{
			Store_Begin();
			DBStatement upd = Store_Prepare("UPDATE outbox SET payload = ? WHERE seq = ? AND attempts = 0");
			if (upd != null)
			{
				SQL_BindParamString(upd, 0, s_Payload, false);
				SQL_BindParamInt(upd, 1, keep);
				Store_Exec(upd);
				delete upd;
			}
			for (int i = 0; i < merged.Length; i++)
			{
				Outbox_DropUnsent(merged.Get(i), "merged", "COMPACTED");
			}
			if (Store_Commit())
			{
				// The merged rows' deltas now travel in the kept row: move their
				// in-flight amounts under its seq, so its result settles them
				// (TitanAPI_GetPendingCounter would stay inflated otherwise).
				int client = Players_FindBySteamId(steamid);
				if (client > 0)
				{
					for (int i = 0; i < merged.Length; i++)
					{
						Counters_MoveInFlight(client, merged.Get(i), keep);
					}
				}
			}
		}
		delete payload;
	}
	delete sums;
	delete keys;
	delete merged;
}

static void Outbox_DropClass(const char[] cls, int count)
{
	DBStatement stmt = Store_Prepare("SELECT seq, type, steamid FROM outbox WHERE attempts = 0 AND class = ? ORDER BY seq LIMIT ?");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamString(stmt, 0, cls, false);
	SQL_BindParamInt(stmt, 1, count > 5000 ? 5000 : count);
	ArrayList seqs = new ArrayList();
	ArrayList types = new ArrayList(ByteCountToCells(TYPE_LEN));
	ArrayList steamids = new ArrayList(ByteCountToCells(STEAMID_LEN));
	if (Store_Exec(stmt))
	{
		char type[TYPE_LEN], steamid[STEAMID_LEN];
		while (SQL_FetchRow(stmt))
		{
			seqs.Push(SQL_FetchInt(stmt, 0));
			SQL_FetchString(stmt, 1, type, sizeof(type));
			SQL_FetchString(stmt, 2, steamid, sizeof(steamid));
			types.PushString(type);
			steamids.PushString(steamid);
		}
	}
	delete stmt;
	char eventId[EVENT_ID_LEN], type[TYPE_LEN], steamid[STEAMID_LEN];
	for (int i = 0; i < seqs.Length; i++)
	{
		int seq = seqs.Get(i);
		Outbox_DropUnsent(seq, "dropped", "OVERFLOW");
		MakeEventId(seq, eventId, sizeof(eventId));
		types.GetString(i, type, sizeof(type));
		steamids.GetString(i, steamid, sizeof(steamid));
		Results_Dispatch(eventId, type, steamid, TitanEvent_Dropped, "OVERFLOW", null);
	}
	delete seqs;
	delete types;
	delete steamids;
}

/**
 * Outbox health for the server heartbeat (TitanAPI_GetOutboxStats): rows
 * waiting, age of the oldest one and rows DROPPED locally in the last 24 h
 * (max age, overflow, recovered counters without a session): events that
 * never reached the server. Server answers (rejected/expired) and merged
 * counter rows are not losses and are not counted.
 */
void Outbox_Stats(int &depth, int &oldestAgeS, int &deadLetter24h)
{
	depth = g_iOutboxCount;
	int oldest = Store_QueryInt("SELECT IFNULL(MIN(occurred_at), 0) FROM outbox");
	oldestAgeS = oldest > 0 ? TitanAPI_NowInternal() - oldest : 0;
	if (oldestAgeS < 0)
	{
		oldestAgeS = 0;
	}
	DBStatement stmt = Store_Prepare("SELECT COUNT(*) FROM dead_letter WHERE at >= ? AND status = 'dropped'");
	deadLetter24h = 0;
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, GetTime() - 86400);
		if (Store_Exec(stmt) && SQL_FetchRow(stmt))
		{
			deadLetter24h = SQL_FetchInt(stmt, 0);
		}
		delete stmt;
	}
}

void Outbox_RefreshCount()
{
	g_iOutboxCount = Store_QueryInt("SELECT COUNT(*) FROM outbox");
}

/**
 * After a clock reset: never-sent rows stamped beyond `serverTime + slack`.
 * Immediate ones expire locally (an action must never apply long after the
 * click); the others are re-stamped to `serverTime`. Sent rows are never
 * touched (their id may already be stored with that body).
 */
void Outbox_RestampFuture(int serverTime, int slack)
{
	DBStatement stmt = Store_Prepare("SELECT seq, type, steamid FROM outbox WHERE attempts = 0 AND deadline_at > 0 AND occurred_at > ? ORDER BY seq LIMIT 500");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamInt(stmt, 0, serverTime + slack);
	ArrayList seqs = new ArrayList();
	ArrayList types = new ArrayList(ByteCountToCells(TYPE_LEN));
	ArrayList steamids = new ArrayList(ByteCountToCells(STEAMID_LEN));
	char type[TYPE_LEN], steamid[STEAMID_LEN], eventId[EVENT_ID_LEN];
	if (Store_Exec(stmt))
	{
		while (SQL_FetchRow(stmt))
		{
			seqs.Push(SQL_FetchInt(stmt, 0));
			SQL_FetchString(stmt, 1, type, sizeof(type));
			SQL_FetchString(stmt, 2, steamid, sizeof(steamid));
			types.PushString(type);
			steamids.PushString(steamid);
		}
	}
	delete stmt;
	for (int i = 0; i < seqs.Length; i++)
	{
		int seq = seqs.Get(i);
		Outbox_DropUnsent(seq, "expired", "CLOCK_SKEW");
		MakeEventId(seq, eventId, sizeof(eventId));
		types.GetString(i, type, sizeof(type));
		steamids.GetString(i, steamid, sizeof(steamid));
		Results_Dispatch(eventId, type, steamid, TitanEvent_Expired, "CLOCK_SKEW", null);
	}
	delete seqs;
	delete types;
	delete steamids;
	Store_Begin();
	stmt = Store_Prepare("UPDATE outbox SET occurred_at = ? WHERE attempts = 0 AND deadline_at = 0 AND occurred_at > ?");
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, serverTime);
		SQL_BindParamInt(stmt, 1, serverTime + slack);
		Store_Exec(stmt);
		delete stmt;
	}
	// Backoffs scheduled on the frozen clock would never come due.
	stmt = Store_Prepare("UPDATE player_chain SET next_try_at = ? WHERE next_try_at > ?");
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, serverTime);
		SQL_BindParamInt(stmt, 1, serverTime + slack);
		Store_Exec(stmt);
		delete stmt;
	}
	Store_Commit();
}
