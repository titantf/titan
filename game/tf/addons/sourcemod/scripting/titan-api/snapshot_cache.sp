// titan-api: the player's flat snapshot in memory (g_Flat, g_Revs,
// g_Sections) and its SQLite cache (§7.1): loaded at connect, replaced per
// section by a snapshot response, patched by batch `hot` values (§7.2).

void Players_LoadCache(int client)
{
	DBStatement stmt = Store_Prepare("SELECT path, value FROM snapshot_values WHERE steamid = ?");
	if (stmt == null)
	{
		return;
	}
	SQL_BindParamString(stmt, 0, g_sSteamId[client], false);
	int rows = 0;
	if (Store_Exec(stmt))
	{
		char path[PATH_LEN], value[VALUE_LEN];
		while (SQL_FetchRow(stmt))
		{
			SQL_FetchString(stmt, 0, path, sizeof(path));
			SQL_FetchString(stmt, 1, value, sizeof(value));
			g_Flat[client].SetString(path, value);
			ClassPicks_OnValue(client, path);
			rows++;
		}
	}
	delete stmt;
	stmt = Store_Prepare("SELECT section, rev FROM snapshot_cache WHERE steamid = ?");
	if (stmt != null)
	{
		SQL_BindParamString(stmt, 0, g_sSteamId[client], false);
		if (Store_Exec(stmt))
		{
			char section[64], rev[REV_LEN];
			while (SQL_FetchRow(stmt))
			{
				SQL_FetchString(stmt, 0, section, sizeof(section));
				SQL_FetchString(stmt, 1, rev, sizeof(rev));
				g_Revs[client].SetString(section, rev);
			}
		}
		delete stmt;
	}
	if (rows > 0)
	{
		g_bLoaded[client] = true;
		g_bFromCache[client] = true;
		Players_FireLoaded(client, true);
	}
}

/**
 * Map start: moves the stored values to the table with fewer pages, once per
 * server (snapshot_rows.sp). Takes a second or two on the largest file, so never
 * with somebody in the game, as when the plugin is loaded in the middle of a map.
 */
void Players_MoveStoredRows()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client))
		{
			return;
		}
	}
	if (g_iTxDepth > 0 || !SnapRows_IsOldTable())
	{
		return;
	}
	char error[256];
	float start = GetEngineTime();
	if (!SnapRows_MoveToOneTree(error, sizeof(error)))
	{
		LogError("%s the stored player values stay in the old table: %s", PLUGIN_TAG, error);
		return;
	}
	LogMessage("%s stored player values moved to one tree in %d ms", PLUGIN_TAG, RoundToNearest((GetEngineTime() - start) * 1000.0));
	Wal_Checkpoint();
}

/** Takes the old values of every section that `flat` brings out of memory. */
static void Players_RemoveOld(int client, JSONObject flat)
{
	StringMap names = new StringMap();
	char section[64];
	JSONObjectKeys keys = flat.Keys();
	while (keys.ReadKey(section, sizeof(section)))
	{
		JSONObject values = view_as<JSONObject>(flat.Get(section));
		if (values == null)
		{
			continue;
		}
		delete values;
		names.SetValue(section, true);
		ClassPicks_OnSectionRemoved(client, section);
	}
	delete keys;
	SnapFlat_Remove(g_Flat[client], names);
	delete names;
}

/** Store one section's new flat values (memory + cache) and its rev. The old ones are out of memory. Inside a transaction. */
static void Players_CacheSection(int client, const char[] section, JSONObject values, JSONObject revs, int now)
{
	char path[PATH_LEN], value[VALUE_LEN], rev[REV_LEN];
	StringMap rows = new StringMap();
	JSONObjectKeys keys = values.Keys();
	while (keys.ReadKey(path, sizeof(path)))
	{
		values.GetString(path, value, sizeof(value));
		g_Flat[client].SetString(path, value);
		ClassPicks_OnValue(client, path);
		rows.SetString(path, value);
	}
	delete keys;
	SnapRows_Replace(g_sSteamId[client], section, rows);
	delete rows;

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
	DBStatement meta = Store_Prepare("INSERT OR REPLACE INTO snapshot_cache (steamid, section, rev, fetched_at) VALUES (?, ?, ?, ?)");
	if (meta != null)
	{
		SQL_BindParamString(meta, 0, g_sSteamId[client], false);
		SQL_BindParamString(meta, 1, section, false);
		SQL_BindParamString(meta, 2, rev, false);
		SQL_BindParamInt(meta, 3, now);
		Store_Exec(meta);
		delete meta;
	}
}

/**
 * `section` came as an error stub (`{ error }`, the API sends no flat values
 * with it) while its live values are already in g_Sections.
 */
static bool Players_KeepsHeld(int client, JSONObject flat, const char[] section)
{
	if ((flat != null && flat.HasKey(section)) || !g_Sections[client].HasKey(section)
		|| g_Sections[client].IsNull(section))
	{
		return false;
	}
	JSONObject held = view_as<JSONObject>(g_Sections[client].Get(section));
	bool live = held != null && !held.HasKey("error");
	delete held;
	return live;
}

/**
 * Keep the live sections for TitanAPI_GetJSON (merged on partial fetches).
 * Takes `sections`. An error stub never replaces live values already here
 * (#1447): the 18+ answer of a player in game does not go away because one
 * read of it timed out.
 */
static void Players_KeepSections(int client, JSONObject sections, JSONObject flat, bool full)
{
	if (sections == null)
	{
		return;
	}
	char section[64];
	if (full || g_Sections[client] == null)
	{
		if (g_Sections[client] != null)
		{
			JSONObjectKeys held = g_Sections[client].Keys();
			while (held.ReadKey(section, sizeof(section)))
			{
				if (sections.HasKey(section) && Players_KeepsHeld(client, flat, section))
				{
					JSON old = g_Sections[client].Get(section);
					sections.Set(section, old);
					delete old;
				}
			}
			delete held;
			delete g_Sections[client];
		}
		g_Sections[client] = sections;
		return;
	}
	JSONObjectKeys keys = sections.Keys();
	while (keys.ReadKey(section, sizeof(section)))
	{
		if (Players_KeepsHeld(client, flat, section))
		{
			continue;
		}
		JSON child = sections.Get(section);
		if (child != null)
		{
			g_Sections[client].Set(section, child);
			delete child;
		}
	}
	delete keys;
	delete sections;
}

/** Apply a snapshot body: flat values (memory + SQLite cache), revs, live sections. */
void Players_ApplySnapshot(int client, JSONObject data, bool full)
{
	JSONObject flat = view_as<JSONObject>(data.Get("flat"));
	JSONObject revs = view_as<JSONObject>(data.Get("revs"));
	JSONObject sections = view_as<JSONObject>(data.Get("sections"));
	ArrayList updated = new ArrayList(ByteCountToCells(64));
	int now = GetTime();
	char section[64];

	Store_Begin();
	if (flat != null)
	{
		Players_RemoveOld(client, flat);
		JSONObjectKeys sectionKeys = flat.Keys();
		while (sectionKeys.ReadKey(section, sizeof(section)))
		{
			JSONObject values = view_as<JSONObject>(flat.Get(section));
			if (values == null)
			{
				continue;
			}
			Players_CacheSection(client, section, values, revs, now);
			if (StrEqual(section, "settings"))
			{
				Players_KeepUnsentSettings(client);
			}
			delete values;
			updated.PushString(section);
		}
		delete sectionKeys;
	}
	Store_Commit();

	Missing_OnAnswer(client, sections, flat); // before the next line takes `sections`
	Players_KeepSections(client, sections, flat, full);
	Slow_AnswerKept();

	bool firstLive = !g_bLoaded[client] || g_bFromCache[client];
	g_bLoaded[client] = true;
	g_bFromCache[client] = false;
	// In-flight counters are NOT cleared here: they leave only with their own
	// counters.delta result (Counters_SettleInFlight, §6). Held ones come back here.
	if (full)
	{
		Held_Apply(client, data);
	}
	if (firstLive)
	{
		Players_FireLoaded(client, false);
	}
	else
	{
		Players_FireSectionsUpdated(client, updated);
	}
	Players_FireSnapshotReady(client);
	Held_Tell(client);
	delete updated;
	delete flat;
	delete revs;
}

/** Batch response `hot`: { "<path>": "<value>" } patches, no refetch (§7.2). */
void Players_ApplyHot(const char[] steamid, JSONObject values)
{
	int client = Players_FindBySteamId(steamid);
	if (client == 0 || g_Flat[client] == null)
	{
		return;
	}
	ArrayList sections = new ArrayList(ByteCountToCells(64));
	DBStatement ins = SnapRows_PrepareInsert();
	char path[PATH_LEN], value[VALUE_LEN], section[64];
	Store_Begin();
	JSONObjectKeys keys = values.Keys();
	while (keys.ReadKey(path, sizeof(path)))
	{
		values.GetString(path, value, sizeof(value));
		g_Flat[client].SetString(path, value);
		ClassPicks_OnValue(client, path);
		if (ins != null)
		{
			SnapRows_Insert(ins, g_sSteamId[client], path, value);
		}
		int dot = FindCharInString(path, '.');
		if (dot > 0)
		{
			strcopy(section, dot + 1 < sizeof(section) ? dot + 1 : sizeof(section), path);
			if (sections.FindString(section) == -1)
			{
				sections.PushString(section);
				Players_RefetchAfterInFlight(client, section);
			}
		}
	}
	delete keys;
	Store_Commit();
	delete ins;
	Players_FireSectionsUpdated(client, sections);
	delete sections;
}
