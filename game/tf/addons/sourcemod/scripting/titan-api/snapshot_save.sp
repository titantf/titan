// titan-api: saves a player's answer in memory (g_Flat, g_Revs) and in the
// local file (snapshot_rows.sp), and only what the answer changes (#2834).
//
// The memory is a copy of the player's rows from the join on, so it says which
// values are new, others or gone. Before, every answer read all rows of the
// player from the file again, up to 3,000 in one frame, to find the few that
// changed, and all players waited for the disk.
//
// Two things break the copy, and both are known here:
// - a value that this server changed itself (a setting, a loadout pick) is not in
//   the file: Players_SetOnlyHere. The next answer writes it, whatever it says;
// - a save that failed: from then on this player's rows are read again.
// Needs g_Flat, g_Revs, g_sSteamId, Store_*, SnapFlat_*, SnapRows_* and ClassPicks_*.

/** The player's rows in the file are those in g_Flat, without the contracts and without s_OnlyHere. */
static bool s_bFileKnown[MAXPLAYERS + 1];
/** The paths this server changed itself since the last answer about them. */
static StringMap s_OnlyHere[MAXPLAYERS + 1];

/** g_Flat holds what the file has: all rows were just read. */
void Players_FileKnown(int client)
{
	s_bFileKnown[client] = true;
}

void Players_FileForget(int client)
{
	s_bFileKnown[client] = false;
	delete s_OnlyHere[client];
}

/** A change of this server's own, before the website knows it: in memory only. */
void Players_SetOnlyHere(int client, const char[] path, const char[] value)
{
	g_Flat[client].SetString(path, value);
	if (s_OnlyHere[client] == null)
	{
		s_OnlyHere[client] = new StringMap();
	}
	s_OnlyHere[client].SetValue(path, true);
}

/** Every section of `flat` replaces the one before, in memory and in the file; `updated` gets their names. */
void Players_SaveFlat(int client, JSONObject flat, JSONObject revs, ArrayList updated)
{
	StringMap names = new StringMap(), seen = new StringMap();
	char section[64];
	bool ok = true;
	Store_Begin();
	DBStatement ins = SnapRows_PrepareInsert();
	DBStatement meta = Store_Prepare("INSERT OR REPLACE INTO snapshot_cache (steamid, section, rev, fetched_at) VALUES (?, ?, ?, ?)");
	JSONObjectKeys keys = flat.Keys();
	while (keys.ReadKey(section, sizeof(section)))
	{
		JSONObject values = view_as<JSONObject>(flat.Get(section));
		if (values == null)
		{
			continue;
		}
		ok = Players_CacheSection(client, section, values, seen, ins) && ok;
		Players_SaveRev(client, section, revs, meta);
		delete values;
		names.SetValue(section, true);
		updated.PushString(section);
	}
	delete keys;
	delete ins;
	delete meta;
	ArrayList gone = SnapFlat_RemoveGone(g_Flat[client], names, seen);
	if (s_bFileKnown[client])
	{
		ok = SnapRows_Delete(g_sSteamId[client], gone) && ok;
	}
	delete gone;
	if (!Store_Commit() || !ok)
	{
		s_bFileKnown[client] = false;
	}
	if (names.ContainsKey("settings"))
	{
		Players_KeepUnsentSettings(client);
	}
	delete names;
	delete seen;
}

/** One section's values in memory and in the file. Inside a transaction. False when a value was not written. */
static bool Players_CacheSection(int client, const char[] section, JSONObject values, StringMap seen, DBStatement ins)
{
	bool stored = SnapRows_IsStored(section);
	bool ok = ins != null;
	StringMap rows = stored && !s_bFileKnown[client] ? new StringMap() : null;
	char path[PATH_LEN], value[VALUE_LEN];
	ClassPicks_OnSectionRemoved(client, section);
	JSONObjectKeys keys = values.Keys();
	while (keys.ReadKey(path, sizeof(path)))
	{
		values.GetString(path, value, sizeof(value));
		bool changed = SnapFlat_Put(g_Flat[client], seen, path, value);
		if (s_OnlyHere[client] != null && s_OnlyHere[client].Remove(path))
		{
			changed = true; // the file has the value from before this server's own change
		}
		ClassPicks_OnValue(client, path);
		if (rows != null)
		{
			rows.SetString(path, value);
		}
		else if (stored && changed && ins != null)
		{
			ok = SnapRows_Insert(ins, g_sSteamId[client], path, value) && ok;
		}
	}
	delete keys;
	if (rows != null || !stored)
	{
		SnapRows_Replace(g_sSteamId[client], section, rows);
	}
	delete rows;
	return ok;
}

/** The version of the section that the answer brought, in memory and in the file. */
static void Players_SaveRev(int client, const char[] section, JSONObject revs, DBStatement meta)
{
	char rev[REV_LEN];
	rev[0] = '\0';
	if (revs != null)
	{
		revs.GetString(section, rev, sizeof(rev));
	}
	g_Revs[client].SetString(section, rev);
	if (!SnapRows_IsStored(section))
	{
		rev[0] = '\0'; // no rows in the file: the next load must not think that it has this version
	}
	if (meta == null)
	{
		return;
	}
	SQL_BindParamString(meta, 0, g_sSteamId[client], false);
	SQL_BindParamString(meta, 1, section, false);
	SQL_BindParamString(meta, 2, rev, false);
	SQL_BindParamInt(meta, 3, GetTime());
	Store_Exec(meta);
}

/** One value of a small update, in memory and in the file. Inside a transaction. */
void Players_SaveHot(int client, const char[] path, const char[] value, DBStatement ins)
{
	g_Flat[client].SetString(path, value);
	ClassPicks_OnValue(client, path);
	if (ins == null || !SnapRows_Insert(ins, g_sSteamId[client], path, value))
	{
		s_bFileKnown[client] = false;
	}
}