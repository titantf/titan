// titan-api: is titan_local.sq3 whole? Checked at every load, before anything else reads it.
//
// The check visits every page in the order of the tables, not of the file. After
// a restart of the machine nothing of the file is in memory, so each page is its
// own wait for the disk: 36 MB took longer than the 8 seconds SourceMod allows,
// this plugin failed to load, and every plugin that needs it was missing for the
// whole first map (Europe MvM, 27 Dec 2026). Reading the file front to back first
// takes a fraction of that, and the check then runs from memory.

/** 64 KB per read. */
#define STORE_READ_CELLS 16384
/** Seconds the read may take: past this the disk is too slow for the check as well. */
#define STORE_READ_MAX 3.0

/**
 * Read the database file once, so that its pages are in memory. Only while the
 * database is closed: closing a second handle drops SQLite's locks on the file.
 * False when the disk is too slow: skip the check then, the next load does it.
 */
bool Store_ReadAhead()
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "data/sqlite/titan_local.sq3");
	if (!FileExists(path))
	{
		return true;
	}
	File file = OpenFile(path, "rb");
	if (file == null)
	{
		return true;
	}
	static int block[STORE_READ_CELLS];
	float start = GetEngineTime();
	int blocks;
	bool whole = true;
	while (file.Read(block, sizeof(block), 4) == sizeof(block))
	{
		blocks++;
		if (GetEngineTime() - start > STORE_READ_MAX)
		{
			whole = false;
			break;
		}
	}
	delete file;
	int ms = RoundToNearest((GetEngineTime() - start) * 1000.0);
	LogMessage("%s local database: read %d KB in %d ms%s", PLUGIN_TAG, blocks * 64, ms, whole ? "" : ", the disk is too slow: its check waits for the next load");
	return whole;
}

/** PRAGMA quick_check == "ok". */
bool Store_QuickCheck()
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
void Store_Quarantine()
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
