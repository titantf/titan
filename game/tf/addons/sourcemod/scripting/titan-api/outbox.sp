// titan-api: event creation (§4.2), the durable outbox and its caps (§4.1); its housekeeping: outbox_upkeep.sp.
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

/**
 * Insert one row and advance its chain. Call inside Store_Begin/Commit. Returns seq (0 on error).
 * An immediate row that never left is given up after `deadlineSeconds` (Outbox_ExpireUnsent);
 * 0: never, it only goes first (the progress that finishes a goal, #1516).
 */
int Outbox_Insert(const char[] steamid, const char[] sessionId, const char[] type, const char[] cls,
	const char[] payload, int v, int occurredAt, bool immediate,
	int deadlineSeconds = IMMEDIATE_DEADLINE_SECONDS)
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
	SQL_BindParamInt(stmt, 8, immediate && deadlineSeconds > 0 ? occurredAt + deadlineSeconds : 0);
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

/** A held row (TitanAPI_EmitHeld) gets its final payload and may go. False when it was sent already. */
bool Outbox_Release(int seq, JSONObject payload)
{
	if (seq <= 0 || payload == null || !payload.ToString(s_Payload, sizeof(s_Payload), JSON_COMPACT | JSON_SORT_KEYS)
		|| strlen(s_Payload) > MAX_PAYLOAD_BYTES)
	{
		return false;
	}
	DBStatement stmt = Store_Prepare("UPDATE outbox SET payload = ? WHERE seq = ? AND attempts = 0");
	if (stmt == null)
	{
		return false;
	}
	SQL_BindParamString(stmt, 0, s_Payload, false);
	SQL_BindParamInt(stmt, 1, seq);
	bool unsent = Store_Exec(stmt) && SQL_GetAffectedRows(stmt) > 0;
	delete stmt;
	// A chain that waits after a failed send (attempts > 0) keeps its own wait.
	stmt = Store_Prepare("UPDATE player_chain SET next_try_at = 0 WHERE attempts = 0 AND steamid = (SELECT chain FROM outbox WHERE seq = ?)");
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, seq);
		Store_Exec(stmt);
		delete stmt;
	}
	g_bFlushRequested = true;
	return unsent;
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
	// Only the row's own chain can link to it. Neither prev_seq nor last_seq has an index:
	// without the chain each drop read the whole outbox and all of player_chain.
	DBStatement stmt = Store_Prepare("UPDATE outbox SET prev_seq = ? WHERE chain = (SELECT chain FROM outbox WHERE seq = ?) AND prev_seq = ?");
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, prev);
		SQL_BindParamInt(stmt, 1, seq);
		SQL_BindParamInt(stmt, 2, seq);
		Store_Exec(stmt);
		delete stmt;
	}
	stmt = Store_Prepare("UPDATE player_chain SET last_seq = ? WHERE steamid = (SELECT chain FROM outbox WHERE seq = ?) AND last_seq = ?");
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, prev);
		SQL_BindParamInt(stmt, 1, seq);
		SQL_BindParamInt(stmt, 2, seq);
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
	if ((client != 0 && !IsHumanClient(client)) || !Autoplay_AllowEvent(client, type, payload))
	{
		return false;
	}
	bool immediate = (flags & TitanEmit_NoDeadline) == TitanEmit_Default && ((flags & TitanEmit_Immediate) != TitanEmit_Default || typeImmediate);
	// A player looks at the screen for this one (titan-api/wait.sp).
	bool waited = client != 0 && (flags & TitanEmit_NoDeadline) == TitanEmit_Default && Wait_IsWaited(type);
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
		type, cls, s_Payload, v, TitanAPI_NowInternal(), immediate,
		waited ? WAIT_DEADLINE_SECONDS : IMMEDIATE_DEADLINE_SECONDS);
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
	if (waited)
	{
		Wait_Begin(seq, g_sSteamId[client], type, immediate);
	}
	if (immediate || waited)
	{
		// With its own lane a player's action does not hurry the others' rows along.
		if (!g_bPressLane || client == 0 || !immediate)
		{
			g_bUrgent = true;
		}
		RequestFrame(Frame_Flush);
	}
	return true;
}

public void Frame_Flush(any unused)
{
	Sync_TryFlush(false);
}
