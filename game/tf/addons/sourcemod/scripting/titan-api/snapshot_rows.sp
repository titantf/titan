// titan-api: the rows of `snapshot_values` (one per flat path of a player's
// snapshot). Only rows that really changed are written: a section used to be
// deleted and inserted again on every fetch, which made up most of the pages a
// WAL checkpoint had to copy, about 1 ms each: a freeze of up to a second (#2587).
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

void SnapRows_Insert(DBStatement ins, const char[] steamid, const char[] path, const char[] value)
{
	SQL_BindParamString(ins, 0, steamid, false);
	SQL_BindParamString(ins, 1, path, false);
	SQL_BindParamString(ins, 2, value, false);
	Store_Exec(ins);
}

/** Make the rows of `section` equal to `want` (path -> value). Call it inside a transaction. */
void SnapRows_Replace(const char[] steamid, const char[] section, StringMap want)
{
	ArrayList gone = SnapRows_Compare(steamid, section, want);
	char path[PATH_LEN], value[VALUE_LEN];
	if (gone.Length > 0)
	{
		DBStatement del = Store_Prepare("DELETE FROM snapshot_values WHERE steamid = ? AND path = ?");
		for (int i = 0; del != null && i < gone.Length; i++)
		{
			gone.GetString(i, path, sizeof(path));
			SQL_BindParamString(del, 0, steamid, false);
			SQL_BindParamString(del, 1, path, false);
			Store_Exec(del);
		}
		delete del;
	}
	delete gone;
	if (want.Size == 0)
	{
		return;
	}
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

/** Takes the rows that are already right out of `want`; returns the paths that `section` no longer has. */
static ArrayList SnapRows_Compare(const char[] steamid, const char[] section, StringMap want)
{
	ArrayList gone = new ArrayList(ByteCountToCells(PATH_LEN));
	DBStatement stmt = Store_Prepare("SELECT path, value FROM snapshot_values WHERE steamid = ? AND substr(path, 1, length(?) + 1) = ? || '.'");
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
