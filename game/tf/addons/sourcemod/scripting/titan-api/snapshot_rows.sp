// titan-api: the rows of `snapshot_values` (one per flat path of a player's
// snapshot). Only rows that really changed are written: a section used to be
// deleted and inserted again on every fetch, which made up most of the pages a
// WAL checkpoint had to copy, about 1 ms each: a freeze of up to a second (#2587).
//
// The contracts (`challenges`) are not stored at all: they are a list by place,
// so one that is done, or another map, moves all behind it. That was 1000 rows
// and more in one frame, and 8 of 10 changed pages of a player. Nothing counts
// on a stored contract anyway, its rule comes only with the live answer.
// Needs Store_Prepare and Store_Exec (store.sp).

/**
 * The statement that writes one flat value (null when SQLite is unusable). A row
 * that is already so stays untouched. A changed one is updated where it is:
 * INSERT OR REPLACE moved it to a new page and wrote its index page too.
 */
DBStatement SnapRows_PrepareInsert()
{
	return Store_Prepare("INSERT INTO snapshot_values (steamid, path, value) VALUES (?, ?, ?) ON CONFLICT(steamid, path) DO UPDATE SET value = excluded.value WHERE snapshot_values.value <> excluded.value");
}

/** False when the value should be in the file and was not written. */
bool SnapRows_Insert(DBStatement ins, const char[] steamid, const char[] path, const char[] value)
{
	if (!SnapRows_IsStored(path))
	{
		return true;
	}
	SQL_BindParamString(ins, 0, steamid, false);
	SQL_BindParamString(ins, 1, path, false);
	SQL_BindParamString(ins, 2, value, false);
	return Store_Exec(ins);
}

/** Is this section, or the section of this path, kept in the file? */
bool SnapRows_IsStored(const char[] path)
{
	return strncmp(path, "challenges", 10) != 0 || (path[10] != '.' && path[10] != '\0');
}

/** Deletes the contracts that an older version stored ('/' is the sign after '.'). Writes nothing when there are none. */
static void SnapRows_ForgetContracts(const char[] steamid)
{
	DBStatement del = Store_Prepare("DELETE FROM snapshot_values WHERE path >= 'challenges.' AND path < 'challenges/' AND steamid = ?");
	if (del != null)
	{
		SQL_BindParamString(del, 0, steamid, false);
		Store_Exec(del);
		delete del;
	}
}

/**
 * The table without row numbers: one tree, in the order of player and path. The
 * first version had the rows in the order they came, plus an index as large as
 * the table, so a player's changes were spread over about twice as many pages
 * (HK MvM, 14 players: 198 table and 174 index pages of 520 changed ones, #2587).
 * The contracts that older versions stored stay behind.
 */
static char s_OneTree[][] = {
	"BEGIN IMMEDIATE",
	"CREATE TABLE snapshot_tree (steamid TEXT NOT NULL, path TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (steamid, path)) WITHOUT ROWID",
	"INSERT INTO snapshot_tree SELECT steamid, path, value FROM snapshot_values WHERE NOT (path >= 'challenges.' AND path < 'challenges/') ORDER BY steamid, path",
	"DROP TABLE snapshot_values",
	"ALTER TABLE snapshot_tree RENAME TO snapshot_values",
	"COMMIT"
};

/** Does `snapshot_values` still have row numbers and a separate index? */
bool SnapRows_IsOldTable()
{
	DBStatement stmt = Store_Prepare("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'snapshot_values' AND sql NOT LIKE '%WITHOUT ROWID%'");
	bool old = stmt != null && Store_Exec(stmt) && SQL_FetchRow(stmt) && SQL_FetchInt(stmt, 0) > 0;
	delete stmt;
	return old;
}

/** Moves the rows to the new table, all or nothing. False: the old one stays, and everything works with it as before. */
bool SnapRows_MoveToOneTree(char[] error, int maxlength)
{
	for (int i = 0; i < sizeof(s_OneTree); i++)
	{
		if (!SQL_FastQuery(g_DB, s_OneTree[i]))
		{
			SQL_GetError(g_DB, error, maxlength);
			if (i > 0)
			{
				SQL_FastQuery(g_DB, "ROLLBACK");
			}
			return false;
		}
	}
	return true;
}

/** Deletes the rows of these paths. Call it inside a transaction. False when one may still be there. */
bool SnapRows_Delete(const char[] steamid, ArrayList paths)
{
	char path[PATH_LEN];
	DBStatement del;
	bool ok = true;
	for (int i = 0; ok && i < paths.Length; i++)
	{
		paths.GetString(i, path, sizeof(path));
		if (!SnapRows_IsStored(path))
		{
			continue;
		}
		if (del == null)
		{
			del = Store_Prepare("DELETE FROM snapshot_values WHERE steamid = ? AND path = ?");
		}
		ok = del != null;
		if (ok)
		{
			SQL_BindParamString(del, 0, steamid, false);
			SQL_BindParamString(del, 1, path, false);
			ok = Store_Exec(del);
		}
	}
	delete del;
	return ok;
}

/**
 * Make the rows of `section` equal to `want` (path -> value), whatever the file
 * has now: it reads all of them. Only for a player whose rows are not known from
 * memory (snapshot_save.sp). Call it inside a transaction.
 */
void SnapRows_Replace(const char[] steamid, const char[] section, StringMap want)
{
	if (!SnapRows_IsStored(section))
	{
		SnapRows_ForgetContracts(steamid);
		return;
	}
	ArrayList gone = SnapRows_Compare(steamid, section, want);
	SnapRows_Delete(steamid, gone);
	delete gone;
	if (want.Size == 0)
	{
		return;
	}
	char path[PATH_LEN], value[VALUE_LEN];
	DBStatement ins = SnapRows_PrepareInsert();
	StringMapSnapshot changed = want.Snapshot();
	for (int i = 0; ins != null && i < changed.Length; i++)
	{
		changed.GetKey(i, path, sizeof(path));
		want.GetString(path, value, sizeof(value));
		SnapRows_Insert(ins, steamid, path, value);
	}
	delete changed;
	delete ins;
}

/**
 * Takes the rows that are already right out of `want`; returns the paths that
 * `section` no longer has. SQLite goes straight to the section's rows ('/' is
 * the sign after '.'): it read all rows of the player for each section (#2834).
 */
static ArrayList SnapRows_Compare(const char[] steamid, const char[] section, StringMap want)
{
	ArrayList gone = new ArrayList(ByteCountToCells(PATH_LEN));
	DBStatement stmt = Store_Prepare("SELECT path, value FROM snapshot_values WHERE steamid = ? AND path >= ? || '.' AND path < ? || '/'");
	if (stmt == null)
	{
		return gone;
	}
	SQL_BindParamString(stmt, 0, steamid, false);
	SQL_BindParamString(stmt, 1, section, false);
	SQL_BindParamString(stmt, 2, section, false);
	if (Store_Exec(stmt))
	{
		char path[PATH_LEN], value[VALUE_LEN], now[VALUE_LEN];
		while (SQL_FetchRow(stmt))
		{
			SQL_FetchString(stmt, 0, path, sizeof(path));
			SQL_FetchString(stmt, 1, value, sizeof(value));
			if (!want.GetString(path, now, sizeof(now)))
			{
				gone.PushString(path);
			}
			else if (StrEqual(value, now))
			{
				want.Remove(path);
			}
		}
	}
	delete stmt;
	return gone;
}
