// titan-api: local SQLite (data/sqlite/titan_local.sq3), §4.1.
//
// Every access is SYNCHRONOUS on the main thread with prepared statements:
// SourceMod runs all threaded SQL of all plugins on one worker thread, where a
// hung remote MySQL of another plugin would stall us. Nothing is ever
// formatted into SQL text. Schema changes are versioned migrations recorded in
// `schema_version`. "No value" is stored as '' / 0 (DBI has no BindNull).

#define SCHEMA_VERSION 2

static char g_Migration1[][] = {
	"CREATE TABLE IF NOT EXISTS outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, class TEXT NOT NULL DEFAULT '', steamid TEXT NOT NULL DEFAULT '', session_id TEXT NOT NULL DEFAULT '', prev_seq INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL, v INTEGER NOT NULL DEFAULT 1, occurred_at INTEGER NOT NULL, deadline_at INTEGER NOT NULL DEFAULT 0, max_age INTEGER NOT NULL DEFAULT 604800, immediate INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, last_error TEXT NOT NULL DEFAULT '')",
	"CREATE INDEX IF NOT EXISTS outbox_player ON outbox(steamid, seq)",
	"CREATE TABLE IF NOT EXISTS player_chain (steamid TEXT PRIMARY KEY, last_seq INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, next_try_at INTEGER NOT NULL DEFAULT 0)",
	"CREATE TABLE IF NOT EXISTS counters (steamid TEXT NOT NULL, key TEXT NOT NULL, delta INTEGER NOT NULL, first_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (steamid, key))",
	"CREATE TABLE IF NOT EXISTS sessions (userid INTEGER NOT NULL, steamid TEXT PRIMARY KEY, session_id TEXT NOT NULL, started_at INTEGER NOT NULL, map_end_at INTEGER NOT NULL DEFAULT 0)",
	"CREATE TABLE IF NOT EXISTS snapshot_cache (steamid TEXT NOT NULL, section TEXT NOT NULL, rev TEXT NOT NULL, fetched_at INTEGER NOT NULL, PRIMARY KEY (steamid, section))",
	"CREATE TABLE IF NOT EXISTS snapshot_values (steamid TEXT NOT NULL, path TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (steamid, path))",
	"CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, etag TEXT NOT NULL DEFAULT '', fetched_at INTEGER NOT NULL)",
	"CREATE TABLE IF NOT EXISTS dead_letter (seq INTEGER PRIMARY KEY, type TEXT NOT NULL, steamid TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL, code TEXT NOT NULL, at INTEGER NOT NULL)"
};

// v2: ordering chains are keyed by `chain` (the steamid for player rows,
// '#<type>' for server-scoped rows, so unrelated server events never block
// each other), and the ready queries are index-only (no per-row scans).
// `player_chain.steamid` holds that chain key.
static char g_Migration2[][] = {
	"ALTER TABLE outbox ADD COLUMN chain TEXT NOT NULL DEFAULT ''",
	"UPDATE outbox SET chain = steamid",
	"CREATE INDEX IF NOT EXISTS outbox_chain ON outbox(chain, seq)",
	"CREATE INDEX IF NOT EXISTS outbox_chain_ready ON outbox(chain, immediate, attempts)",
	"CREATE INDEX IF NOT EXISTS outbox_counters ON outbox(type, attempts, steamid, session_id)"
};

bool Store_Open()
{
	char error[256];
	g_DB = SQLite_UseDatabase("titan_local", error, sizeof(error));
	if (g_DB == null)
	{
		LogError("%s SQLite_UseDatabase failed: %s", PLUGIN_TAG, error);
		return false;
	}
	if (!Store_QuickCheck())
	{
		// A malformed file would fail every write forever: quarantine it and
		// start with a fresh one (the server keeps what was already sent).
		delete g_DB;
		Store_Quarantine();
		g_DB = SQLite_UseDatabase("titan_local", error, sizeof(error));
		if (g_DB == null)
		{
			LogError("%s SQLite_UseDatabase failed after quarantine: %s", PLUGIN_TAG, error);
			return false;
		}
	}
	SQL_FastQuery(g_DB, "PRAGMA journal_mode=WAL");
	SQL_FastQuery(g_DB, "PRAGMA synchronous=NORMAL");
	SQL_FastQuery(g_DB, "PRAGMA busy_timeout=50");
	return Store_Migrate();
}

/** PRAGMA quick_check == "ok". */
static bool Store_QuickCheck()
{
	DBResultSet rs = SQL_Query(g_DB, "PRAGMA quick_check");
	if (rs == null)
	{
		return false;
	}
	char result[64];
	result[0] = '\0';
	if (rs.FetchRow())
	{
		rs.FetchString(0, result, sizeof(result));
	}
	delete rs;
	return StrEqual(result, "ok");
}

/** Rename titan_local.sq3 (+ WAL/SHM) to titan_local.corrupt-<time>.sq3. */
static void Store_Quarantine()
{
	char base[PLATFORM_MAX_PATH], target[PLATFORM_MAX_PATH], from[PLATFORM_MAX_PATH], to[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, base, sizeof(base), "data/sqlite/titan_local.sq3");
	BuildPath(Path_SM, target, sizeof(target), "data/sqlite/titan_local.corrupt-%d.sq3", GetTime());
	RenameFile(target, base);
	char suffixes[][] = { "-wal", "-shm" };
	for (int i = 0; i < sizeof(suffixes); i++)
	{
		Format(from, sizeof(from), "%s%s", base, suffixes[i]);
		Format(to, sizeof(to), "%s%s", target, suffixes[i]);
		if (FileExists(from))
		{
			RenameFile(to, from);
		}
	}
	LogError("%s local database failed PRAGMA quick_check: moved to %s and recreated (unsent events in it are lost)", PLUGIN_TAG, target);
}

static int Store_CurrentVersion()
{
	if (!SQL_FastQuery(g_DB, "CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)"))
	{
		return -1;
	}
	DBStatement stmt = Store_Prepare("SELECT MAX(version) FROM schema_version");
	int version = 0;
	if (stmt != null && Store_Exec(stmt) && SQL_FetchRow(stmt) && !SQL_IsFieldNull(stmt, 0))
	{
		version = SQL_FetchInt(stmt, 0);
	}
	delete stmt;
	return version;
}

static bool Store_ApplyMigration(int version)
{
	bool ok = true;
	Store_Begin();
	if (version == 1)
	{
		for (int i = 0; i < sizeof(g_Migration1) && ok; i++)
		{
			ok = Store_Fast(g_Migration1[i]);
		}
	}
	else if (version == 2)
	{
		for (int i = 0; i < sizeof(g_Migration2) && ok; i++)
		{
			ok = Store_Fast(g_Migration2[i]);
		}
	}
	if (ok)
	{
		DBStatement stmt = Store_Prepare("INSERT INTO schema_version (version) VALUES (?)");
		ok = stmt != null;
		if (ok)
		{
			SQL_BindParamInt(stmt, 0, version);
			ok = Store_Exec(stmt);
		}
		delete stmt;
	}
	if (ok)
	{
		Store_Commit();
		LogMessage("%s local schema migrated to v%d", PLUGIN_TAG, version);
	}
	else
	{
		Store_Rollback();
	}
	return ok;
}

bool Store_Migrate()
{
	int current = Store_CurrentVersion();
	if (current < 0)
	{
		return false;
	}
	if (current > SCHEMA_VERSION)
	{
		LogError("%s local schema v%d is newer than this plugin (v%d)", PLUGIN_TAG, current, SCHEMA_VERSION);
		return false;
	}
	for (int v = current + 1; v <= SCHEMA_VERSION; v++)
	{
		if (!Store_ApplyMigration(v))
		{
			return false;
		}
	}
	return true;
}

/* ------------------------------ statements --------------------------------- */

DBStatement Store_Prepare(const char[] sql)
{
	char error[256];
	DBStatement stmt = SQL_PrepareQuery(g_DB, sql, error, sizeof(error));
	if (stmt == null)
	{
		LogError("%s prepare failed: %s", PLUGIN_TAG, error);
	}
	return stmt;
}

bool Store_Exec(DBStatement stmt)
{
	if (SQL_Execute(stmt))
	{
		return true;
	}
	char error[256];
	SQL_GetError(stmt, error, sizeof(error));
	LogError("%s query failed: %s", PLUGIN_TAG, error);
	return false;
}

bool Store_Fast(const char[] sql)
{
	if (SQL_FastQuery(g_DB, sql))
	{
		return true;
	}
	char error[256];
	SQL_GetError(g_DB, error, sizeof(error));
	LogError("%s query failed: %s", PLUGIN_TAG, error);
	return false;
}

/**
 * Nested BEGIN/COMMIT: only the outermost pair reaches SQLite. A failed
 * BEGIN (busy, I/O) marks the whole nest failed: its writes may have
 * autocommitted one by one, so the outermost Store_Commit reports false.
 */
static bool s_bTxFailed;

bool Store_Begin()
{
	if (g_iTxDepth++ == 0)
	{
		s_bTxFailed = !Store_Fast("BEGIN IMMEDIATE");
	}
	return !s_bTxFailed;
}

/** False when BEGIN or COMMIT failed (the caller must not report success). */
bool Store_Commit()
{
	if (g_iTxDepth <= 0)
	{
		return false;
	}
	if (--g_iTxDepth > 0)
	{
		return !s_bTxFailed;
	}
	if (s_bTxFailed)
	{
		s_bTxFailed = false;
		return false;
	}
	if (Store_Fast("COMMIT"))
	{
		return true;
	}
	// COMMIT failed (SQLITE_FULL/IOERR/BUSY): make sure nothing stays open.
	SQL_FastQuery(g_DB, "ROLLBACK");
	return false;
}

void Store_Rollback()
{
	if (g_iTxDepth > 0 && --g_iTxDepth == 0)
	{
		if (!s_bTxFailed)
		{
			Store_Fast("ROLLBACK");
		}
		s_bTxFailed = false;
	}
}

/** Single-row integer query; `arg` is bound as the only parameter when the SQL has one. */
int Store_QueryInt(const char[] sql, const char[] arg = "", int fallback = 0)
{
	DBStatement stmt = Store_Prepare(sql);
	if (stmt == null)
	{
		return fallback;
	}
	if (StrContains(sql, "?") != -1)
	{
		SQL_BindParamString(stmt, 0, arg, false);
	}
	int value = fallback;
	if (Store_Exec(stmt) && SQL_FetchRow(stmt) && !SQL_IsFieldNull(stmt, 0))
	{
		value = SQL_FetchInt(stmt, 0);
	}
	delete stmt;
	return value;
}

/* ----------------------------------- kv ------------------------------------ */

bool Store_KvGet(const char[] key, char[] value, int maxlen, int maxAgeSeconds = 0)
{
	DBStatement stmt = Store_Prepare("SELECT v, fetched_at FROM kv WHERE k = ?");
	if (stmt == null)
	{
		return false;
	}
	SQL_BindParamString(stmt, 0, key, false);
	bool found = false;
	if (Store_Exec(stmt) && SQL_FetchRow(stmt))
	{
		int fetchedAt = SQL_FetchInt(stmt, 1);
		if (maxAgeSeconds <= 0 || GetTime() - fetchedAt <= maxAgeSeconds)
		{
			SQL_FetchString(stmt, 0, value, maxlen);
			found = true;
		}
	}
	delete stmt;
	return found;
}

void Store_KvSet(const char[] key, const char[] value, const char[] etag = "")
{
	DBStatement stmt = Store_Prepare("INSERT INTO kv (k, v, etag, fetched_at) VALUES (?, ?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, etag = excluded.etag, fetched_at = excluded.fetched_at");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamString(stmt, 0, key, false);
	SQL_BindParamString(stmt, 1, value, false);
	SQL_BindParamString(stmt, 2, etag, false);
	SQL_BindParamInt(stmt, 3, GetTime());
	Store_Exec(stmt);
	delete stmt;
}

bool Store_KvGetEtag(const char[] key, char[] etag, int maxlen)
{
	DBStatement stmt = Store_Prepare("SELECT etag FROM kv WHERE k = ?");
	if (stmt == null)
	{
		return false;
	}
	SQL_BindParamString(stmt, 0, key, false);
	bool found = Store_Exec(stmt) && SQL_FetchRow(stmt);
	if (found)
	{
		SQL_FetchString(stmt, 0, etag, maxlen);
	}
	delete stmt;
	return found && etag[0] != '\0';
}

void Store_KvDeletePrefix(const char[] prefix)
{
	DBStatement stmt = Store_Prepare("DELETE FROM kv WHERE substr(k, 1, length(?)) = ?");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamString(stmt, 0, prefix, false);
	SQL_BindParamString(stmt, 1, prefix, false);
	Store_Exec(stmt);
	delete stmt;
}

/** Install identity (§5.6): generated once, kept in kv. Never copy titan_local.sq3 between boxes. */
void Store_LoadInstallId()
{
	if (Store_KvGet("install_id", g_sInstallId, sizeof(g_sInstallId)) && strlen(g_sInstallId) == 36)
	{
		return;
	}
	UUIDv4(g_sInstallId, sizeof(g_sInstallId));
	Store_KvSet("install_id", g_sInstallId);
	LogMessage("%s new install id %s", PLUGIN_TAG, g_sInstallId);
}

/** Map start: snapshot cache > 30 days and get:* reads > 24 h (or beyond 2 000 rows) are purged. */
void Store_PurgeCaches()
{
	int now = GetTime();
	DBStatement stmt = Store_Prepare("DELETE FROM snapshot_values WHERE steamid IN (SELECT steamid FROM snapshot_cache GROUP BY steamid HAVING MAX(fetched_at) < ?)");
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, now - 30 * 86400);
		Store_Exec(stmt);
		delete stmt;
	}
	stmt = Store_Prepare("DELETE FROM snapshot_cache WHERE fetched_at < ?");
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, now - 30 * 86400);
		Store_Exec(stmt);
		delete stmt;
	}
	stmt = Store_Prepare("DELETE FROM kv WHERE substr(k, 1, 4) = 'get:' AND (fetched_at < ? OR k NOT IN (SELECT k FROM kv WHERE substr(k, 1, 4) = 'get:' ORDER BY fetched_at DESC LIMIT 2000))");
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, now - 86400);
		Store_Exec(stmt);
		delete stmt;
	}
	stmt = Store_Prepare("DELETE FROM dead_letter WHERE at < ?");
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, now - DEAD_LETTER_DAYS * 86400);
		Store_Exec(stmt);
		delete stmt;
	}
}

/* ------------------------------- seq floor --------------------------------- */

/** Gap left after an unclean shutdown (lost WAL commits, VM snapshot restore). */
#define SEQ_UNCLEAN_GAP 100000
/** Margin above the server's seq floor once a rewind is detected. */
#define SEQ_FLOOR_MARGIN 1000

static int Store_CurrentSeq()
{
	return Store_QueryInt("SELECT seq FROM sqlite_sequence WHERE name = 'outbox'", "", 0);
}

static void Store_SetSequence(int seq)
{
	DBStatement stmt = Store_Prepare("UPDATE sqlite_sequence SET seq = ? WHERE name = 'outbox' AND seq < ?");
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, seq);
		SQL_BindParamInt(stmt, 1, seq);
		Store_Exec(stmt);
		delete stmt;
	}
	stmt = Store_Prepare("INSERT INTO sqlite_sequence (name, seq) SELECT 'outbox', ? WHERE NOT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'outbox')");
	if (stmt != null)
	{
		SQL_BindParamInt(stmt, 0, seq);
		Store_Exec(stmt);
		delete stmt;
	}
}

/**
 * The server's highest stored seq of this install (ping / batch `seqFloor`).
 * The server's floor is the LAST seq it stored, so `floor == current` is the
 * steady state after the outbox drained (the newest row was answered) and
 * never a rewind. Only a floor strictly ABOVE the local sequence (VM snapshot
 * restore, lost commits) would make the next ids reuse stored ones: then the
 * sequence jumps above it. Seqs need not be contiguous: the chain uses
 * explicit prev_seq links.
 */
void Store_RaiseSeqFloor(int floor)
{
	int current = Store_CurrentSeq();
	if (floor <= current)
	{
		return;
	}
	LogError("%s local event seq %d is below the server's %d (snapshot restore or lost commits): raised to %d", PLUGIN_TAG, current, floor, floor + SEQ_FLOOR_MARGIN);
	Store_SetSequence(floor + SEQ_FLOOR_MARGIN);
	Store_CheckSeqHeadroom();
}

/** Above this the 32-bit event seq is close to overflowing (SQL_GetInsertId would fail). */
#define SEQ_WARN_ABOVE 1900000000

/** Log (at most hourly) when the event seq approaches 2^31: every emit fails past it. */
void Store_CheckSeqHeadroom()
{
	static int s_LastWarn;
	int current = Store_CurrentSeq();
	if (current < SEQ_WARN_ABOVE || (s_LastWarn != 0 && GetTime() - s_LastWarn < 3600))
	{
		return;
	}
	s_LastWarn = GetTime();
	LogError("%s local event seq %d is close to 2^31: a new install id is needed before it overflows (docs/game/ARCHITECTURE.md §4.1)", PLUGIN_TAG, current);
}

/**
 * Plugin start: after an unclean shutdown the last commits (and the
 * sqlite_sequence bump with them) may be lost, so the next ids could repeat
 * ones the server already stored. Skip a gap before anything is emitted.
 */
void Store_CheckCleanShutdown()
{
	char value[8];
	bool clean = Store_KvGet("clean_shutdown", value, sizeof(value)) && StrEqual(value, "1");
	int current = Store_CurrentSeq();
	if (!clean && current > 0 && current < SEQ_WARN_ABOVE)
	{
		LogMessage("%s previous run did not shut down cleanly: event seq %d -> %d", PLUGIN_TAG, current, current + SEQ_UNCLEAN_GAP);
		Store_SetSequence(current + SEQ_UNCLEAN_GAP);
	}
	Store_KvSet("clean_shutdown", "0");
}

void Store_MarkCleanShutdown()
{
	Store_KvSet("clean_shutdown", "1");
}
