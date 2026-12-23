// titan-api: hot counters (§6). Damage, kills, XP, playtime never become one
// event each: TitanAPI_AddCounter adds to an in-memory map (authoritative),
// mirrored to SQLite every 5 s (a crash loses ≤ 5 s), and turned into ONE
// `counters.delta` event per player on flush (debounced: every 15 s, on
// threshold/urgent, round end, map end, disconnect, plugin end).

static char s_CounterPayload[PAYLOAD_BUF];

void Counters_Init(int client)
{
	delete g_Counters[client];
	delete g_CountersDirty[client];
	delete g_CountersInFlight[client];
	Counters_FreeInFlight(client);
	g_Counters[client] = new StringMap();
	g_CountersDirty[client] = new StringMap();
	g_CountersInFlight[client] = new StringMap();
	g_CountersInFlightBySeq[client] = new StringMap();
	g_iCounterFirstAt[client] = 0;
	g_iNextCounterFlush[client] = 0;
}

void Counters_Free(int client)
{
	delete g_Counters[client];
	delete g_CountersDirty[client];
	delete g_CountersInFlight[client];
	Counters_FreeInFlight(client);
}

static void Counters_FreeInFlight(int client)
{
	if (g_CountersInFlightBySeq[client] == null)
	{
		return;
	}
	StringMapSnapshot snap = g_CountersInFlightBySeq[client].Snapshot();
	char seq[16];
	for (int i = 0; i < snap.Length; i++)
	{
		snap.GetKey(i, seq, sizeof(seq));
		StringMap deltas;
		if (g_CountersInFlightBySeq[client].GetValue(seq, deltas))
		{
			delete deltas;
		}
	}
	delete snap;
	delete g_CountersInFlightBySeq[client];
}

void Counters_Add(int client, const char[] key, int delta)
{
	if (delta == 0 || g_Counters[client] == null || (TitanAutoplay_Is(client) && !Autoplay_CounterCounts(key)))
	{
		return;
	}
	if (!IsValidCounterKey(key))
	{
		LogError("%s invalid counter key \"%s\"", PLUGIN_TAG, key);
		return;
	}
	int value;
	g_Counters[client].GetValue(key, value);
	g_Counters[client].SetValue(key, value + delta);
	int dirty;
	g_CountersDirty[client].GetValue(key, dirty);
	g_CountersDirty[client].SetValue(key, dirty + delta);
	g_bDirtyCounters = true;
	int now = TitanAPI_NowInternal();
	if (g_iCounterFirstAt[client] == 0)
	{
		g_iCounterFirstAt[client] = now;
		g_iNextCounterFlush[client] = now + g_iCounterFlushSec;
	}
	// Threshold: many distinct keys flush early (a counters.delta carries ≤ 200 entries).
	if (g_Counters[client].Size >= 150)
	{
		Counters_Flush(client);
	}
}

int Counters_GetPending(int client, const char[] key)
{
	int total = 0, value = 0;
	if (g_Counters[client] != null && g_Counters[client].GetValue(key, value))
	{
		total += value;
	}
	if (g_CountersInFlight[client] != null && g_CountersInFlight[client].GetValue(key, value))
	{
		total += value;
	}
	return total;
}

/** Mirror the dirty deltas of every player into SQLite (`delta = delta + ?`). */
void Counters_Persist()
{
	g_bDirtyCounters = false;
	DBStatement stmt = Store_Prepare("INSERT INTO counters (steamid, key, delta, first_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(steamid, key) DO UPDATE SET delta = delta + excluded.delta, updated_at = excluded.updated_at");
	if (stmt == null)
	{
		return;
	}
	int now = TitanAPI_NowInternal();
	Store_Begin();
	char key[KEY_LEN];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_CountersDirty[client] == null || g_CountersDirty[client].Size == 0)
		{
			continue;
		}
		StringMapSnapshot snap = g_CountersDirty[client].Snapshot();
		for (int i = 0; i < snap.Length; i++)
		{
			snap.GetKey(i, key, sizeof(key));
			int delta;
			g_CountersDirty[client].GetValue(key, delta);
			if (delta == 0)
			{
				continue;
			}
			SQL_BindParamString(stmt, 0, g_sSteamId[client], false);
			SQL_BindParamString(stmt, 1, key, false);
			SQL_BindParamInt(stmt, 2, delta);
			SQL_BindParamInt(stmt, 3, g_iCounterFirstAt[client] > 0 ? g_iCounterFirstAt[client] : now);
			SQL_BindParamInt(stmt, 4, now);
			Store_Exec(stmt);
		}
		delete snap;
		g_CountersDirty[client].Clear();
	}
	Store_Commit();
	delete stmt;
}

/**
 * Flush: in ONE SQLite transaction insert one counters.delta event with the
 * in-memory deltas F and subtract F from the mirror (never a wholesale
 * delete, so a delta added in between is never lost). F moves to in-flight
 * until the response's hot values (or a refetch) reflect it.
 */
void Counters_Flush(int client, bool urgent = false)
{
	if (g_Counters[client] == null || g_Counters[client].Size == 0 || !Players_HasSession(client))
	{
		return;
	}
	if (g_bDirtyCounters)
	{
		Counters_Persist();
	}
	int now = TitanAPI_NowInternal();
	int from = g_iCounterFirstAt[client] > 0 ? g_iCounterFirstAt[client] : now;
	ArrayList included = new ArrayList(ByteCountToCells(KEY_LEN));
	char key[KEY_LEN];
	bool ok = Counters_BuildPayload(g_Counters[client], from, now, included, s_CounterPayload, sizeof(s_CounterPayload))
		&& strlen(s_CounterPayload) <= MAX_PAYLOAD_BYTES;
	if (!ok)
	{
		delete included;
		return;
	}

	Store_Begin();
	int seq = Outbox_Insert(g_sSteamId[client], g_sSessionId[client], "counters.delta", "progress",
		s_CounterPayload, 1, now, urgent, 0);
	if (seq <= 0)
	{
		Store_Rollback();
		delete included;
		return;
	}
	DBStatement sub = Store_Prepare("UPDATE counters SET delta = delta - ? WHERE steamid = ? AND key = ?");
	for (int i = 0; i < included.Length; i++)
	{
		included.GetString(i, key, sizeof(key));
		int delta;
		g_Counters[client].GetValue(key, delta);
		if (sub != null)
		{
			SQL_BindParamInt(sub, 0, delta);
			SQL_BindParamString(sub, 1, g_sSteamId[client], false);
			SQL_BindParamString(sub, 2, key, false);
			Store_Exec(sub);
		}
	}
	delete sub;
	DBStatement clean = Store_Prepare("DELETE FROM counters WHERE steamid = ? AND delta = 0");
	if (clean != null)
	{
		SQL_BindParamString(clean, 0, g_sSteamId[client], false);
		Store_Exec(clean);
		delete clean;
	}
	if (!Store_Commit())
	{
		// Nothing was queued: the deltas stay pending in memory for the next flush.
		LogError("%s counters.delta of %s could not be committed locally", PLUGIN_TAG, g_sSteamId[client]);
		delete included;
		return;
	}

	// F is in flight under this event's seq until ITS result arrives (§6).
	StringMap flight = new StringMap();
	for (int i = 0; i < included.Length; i++)
	{
		included.GetString(i, key, sizeof(key));
		int delta;
		g_Counters[client].GetValue(key, delta);
		g_Counters[client].Remove(key);
		if (delta == 0)
		{
			continue;
		}
		flight.SetValue(key, delta);
		int inFlight;
		g_CountersInFlight[client].GetValue(key, inFlight);
		g_CountersInFlight[client].SetValue(key, inFlight + delta);
	}
	char seqKey[16];
	IntToString(seq, seqKey, sizeof(seqKey));
	g_CountersInFlightBySeq[client].SetValue(seqKey, flight);
	delete included;
	if (g_Counters[client].Size == 0)
	{
		g_iCounterFirstAt[client] = 0;
		g_iNextCounterFlush[client] = 0;
	}
	else
	{
		g_iCounterFirstAt[client] = now;
		g_iNextCounterFlush[client] = now + 1;
	}
	if (urgent)
	{
		g_bUrgent = true;
		RequestFrame(Frame_Flush);
	}
}

void Counters_FlushAll(bool urgent)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Players_HasSession(client))
		{
			Counters_Flush(client, urgent);
		}
	}
}

/** Timer: flush players whose debounce window elapsed. */
void Counters_FlushDue()
{
	int now = TitanAPI_NowInternal();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_iNextCounterFlush[client] > 0 && now >= g_iNextCounterFlush[client] && Players_HasSession(client))
		{
			Counters_Flush(client);
			Players_FlushSettings(client);
		}
	}
}

/**
 * A counters.delta got its terminal result (applied/duplicate: the same
 * response's hot values reflect it; rejected/expired/dropped: it never
 * lands): its deltas leave the in-flight totals. Snapshots and unrelated
 * hot values never clear in-flight progress.
 */
void Counters_SettleInFlight(int client, int seq)
{
	if (g_CountersInFlightBySeq[client] == null || seq <= 0)
	{
		return;
	}
	char seqKey[16];
	IntToString(seq, seqKey, sizeof(seqKey));
	StringMap flight;
	if (!g_CountersInFlightBySeq[client].GetValue(seqKey, flight))
	{
		return;
	}
	g_CountersInFlightBySeq[client].Remove(seqKey);
	StringMapSnapshot snap = flight.Snapshot();
	char key[KEY_LEN];
	for (int i = 0; i < snap.Length; i++)
	{
		snap.GetKey(i, key, sizeof(key));
		int delta, inFlight;
		flight.GetValue(key, delta);
		g_CountersInFlight[client].GetValue(key, inFlight);
		inFlight -= delta;
		if (inFlight == 0)
		{
			g_CountersInFlight[client].Remove(key);
		}
		else
		{
			g_CountersInFlight[client].SetValue(key, inFlight);
		}
	}
	delete snap;
	delete flight;
}

/**
 * Compaction folded counters.delta `fromSeq` into `toSeq` (Outbox_MergeCounters):
 * its in-flight deltas now settle with `toSeq`'s result.
 */
void Counters_MoveInFlight(int client, int fromSeq, int toSeq)
{
	if (g_CountersInFlightBySeq[client] == null || fromSeq <= 0 || toSeq <= 0)
	{
		return;
	}
	char fromKey[16], toKey[16];
	IntToString(fromSeq, fromKey, sizeof(fromKey));
	IntToString(toSeq, toKey, sizeof(toKey));
	StringMap from;
	if (!g_CountersInFlightBySeq[client].GetValue(fromKey, from))
	{
		return;
	}
	g_CountersInFlightBySeq[client].Remove(fromKey);
	StringMap to;
	if (!g_CountersInFlightBySeq[client].GetValue(toKey, to))
	{
		g_CountersInFlightBySeq[client].SetValue(toKey, from);
		return;
	}
	StringMapSnapshot snap = from.Snapshot();
	char key[KEY_LEN];
	for (int i = 0; i < snap.Length; i++)
	{
		snap.GetKey(i, key, sizeof(key));
		int a, b;
		from.GetValue(key, a);
		to.GetValue(key, b);
		to.SetValue(key, a + b);
	}
	delete snap;
	delete from;
}

/** Entries per recovered counters.delta row (the server accepts ≤ 200). */
#define RECOVER_MAX_KEYS 200
/** Payload budget per recovered row (keys up to KEY_LEN make 200 entries exceed 8 KiB). */
#define RECOVER_MAX_BYTES 7680

/**
 * Plugin start: counters mirrored before a crash become counters.delta rows of
 * the player's last session — split into rows of ≤ 200 keys and ≤ 7.5 KiB, so
 * nothing is cut — or are dead-lettered (status 'dropped', code NO_SESSION)
 * when no session is known. Nothing is deleted silently.
 */
void Counters_RecoverOrphans()
{
	DBStatement stmt = Store_Prepare("SELECT c.steamid, c.key, c.delta, c.first_at, IFNULL(s.session_id, '') FROM counters c LEFT JOIN sessions s ON s.steamid = c.steamid WHERE c.delta != 0 ORDER BY c.steamid");
	if (stmt == null)
	{
		return;
	}
	char steamid[STEAMID_LEN], current[STEAMID_LEN], key[KEY_LEN], session[EVENT_ID_LEN], currentSession[EVENT_ID_LEN];
	current[0] = '\0';
	currentSession[0] = '\0';
	JSONArray list = null;
	int from = 0, bytes = 0, entries = 0, rows = 0, dropped = 0;
	bool ok = true;
	Store_Begin();
	if (Store_Exec(stmt))
	{
		while (SQL_FetchRow(stmt))
		{
			SQL_FetchString(stmt, 0, steamid, sizeof(steamid));
			if (!StrEqual(steamid, current))
			{
				ok = Counters_EmitRecovered(current, currentSession, list, from, rows, dropped) && ok;
				strcopy(current, sizeof(current), steamid);
				SQL_FetchString(stmt, 4, session, sizeof(session));
				strcopy(currentSession, sizeof(currentSession), session);
				from = 0;
				bytes = 0;
			}
			SQL_FetchString(stmt, 1, key, sizeof(key));
			int firstAt = SQL_FetchInt(stmt, 3);
			int size = strlen(key) + 32;
			// Row full: emit it and continue in a new one (same session).
			if (list != null && (list.Length >= RECOVER_MAX_KEYS || bytes + size > RECOVER_MAX_BYTES))
			{
				ok = Counters_EmitRecovered(current, currentSession, list, from, rows, dropped) && ok;
				bytes = 0;
			}
			if (list == null)
			{
				list = new JSONArray();
			}
			if (from == 0 || firstAt < from)
			{
				from = firstAt;
			}
			JSONObject entry = new JSONObject();
			entry.SetString("key", key);
			entry.SetInt("delta", SQL_FetchInt(stmt, 2));
			list.Push(entry);
			delete entry;
			bytes += size;
			entries++;
		}
	}
	delete stmt;
	ok = Counters_EmitRecovered(current, currentSession, list, from, rows, dropped) && ok;
	if (!ok)
	{
		// Keep the mirror: the next start tries again rather than losing it.
		Store_Rollback();
		LogError("%s recovered counters could not be queued; kept for the next start", PLUGIN_TAG);
		return;
	}
	Store_Fast("DELETE FROM counters");
	Store_Commit();
	if (entries > 0)
	{
		LogMessage("%s recovered %d counter entries from the last run: %d counters.delta row(s), %d dead-lettered (no session)", PLUGIN_TAG, entries, rows, dropped);
	}
}

/**
 * One recovered row (`list` is consumed). Without a session it goes to
 * dead_letter (status 'dropped', code NO_SESSION; local rows use seq ≤ 0).
 * False when a write failed.
 */
static bool Counters_EmitRecovered(const char[] steamid, const char[] session, JSONArray &list, int from, int &rows, int &dropped)
{
	if (list == null)
	{
		return true;
	}
	bool ok = true;
	if (steamid[0] != '\0' && list.Length > 0)
	{
		JSONObject payload = new JSONObject();
		payload.Set("counters", list);
		int now = TitanAPI_NowInternal();
		payload.SetInt("from", from > 0 ? from : now);
		payload.SetInt("to", now);
		bool encoded = payload.ToString(s_CounterPayload, sizeof(s_CounterPayload), JSON_COMPACT | JSON_SORT_KEYS)
			&& strlen(s_CounterPayload) <= MAX_PAYLOAD_BYTES;
		delete payload;
		if (!encoded)
		{
			LogError("%s recovered counters of %s do not fit one row", PLUGIN_TAG, steamid);
			ok = false;
		}
		else if (session[0] != '\0')
		{
			ok = Outbox_Insert(steamid, session, "counters.delta", "progress", s_CounterPayload, 1, now, false) > 0;
			rows++;
		}
		else
		{
			DBStatement dl = Store_Prepare("INSERT INTO dead_letter (seq, type, steamid, payload, status, code, at) VALUES ((SELECT MIN(0, IFNULL(MIN(seq), 0)) - 1 FROM dead_letter), 'counters.delta', ?, ?, 'dropped', 'NO_SESSION', ?)");
			ok = dl != null;
			if (ok)
			{
				SQL_BindParamString(dl, 0, steamid, false);
				SQL_BindParamString(dl, 1, s_CounterPayload, false);
				SQL_BindParamInt(dl, 2, GetTime());
				ok = Store_Exec(dl);
				delete dl;
			}
			dropped++;
		}
	}
	delete list;
	return ok;
}

/** After a clock reset: flush schedules set on the frozen clock come due again. */
void Counters_ClampSchedules(int now)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_iNextCounterFlush[client] > now + g_iCounterFlushSec)
		{
			g_iNextCounterFlush[client] = now + 1;
		}
		if (g_iCounterFirstAt[client] > now)
		{
			g_iCounterFirstAt[client] = now;
		}
	}
}
