// titan-api: WAL checkpoints only when a stall does not matter (#1145).
//
// A checkpoint copies the WAL into titan_local.sq3 and fsyncs both files.
// SQLite ran one inside whichever commit pushed the WAL past 1000 pages, so it
// landed in a game frame: 50-150 ms hitches for every player at once. Now the
// connection never checkpoints by itself (wal_autocheckpoint=0); one runs at
// map end, where nobody feels it, and on a server without human players. With
// players on, only a very large WAL forces one: at a round end past
// WAL_ROUND_BYTES, in a round past WAL_MAX_BYTES. HK x1000 with 12 players
// writes 128 MB in 25 minutes, and that checkpoint took 1016 ms (#2587).
//
// Its length follows the number of different pages in the WAL, not the WAL's
// size: about 1 ms each on our disks. So write only what changed
// (snapshot_rows.sp, #2587); one that takes WAL_SLOW_MS with players on is logged.
//
// Every commit still goes to the WAL as before (synchronous=NORMAL), so a srcds
// crash loses nothing. Not on another thread: SourceMod opens SQLite in shared
// cache mode, where a checkpoint on a second connection would hold the cache
// lock that the main thread's queries wait for.

/** WAL size that forces a checkpoint with players on: 512 MB, more than one map writes. */
#define WAL_MAX_BYTES 536870912
/** WAL size worth a checkpoint on a server without human players. */
#define WAL_IDLE_BYTES 1048576
/** WAL size worth a checkpoint at a round end: 256 MB, so a normal map has none before its end. */
#define WAL_ROUND_BYTES 268435456
/** A checkpoint this long with players on is logged. */
#define WAL_SLOW_MS 100

static char s_WalPath[PLATFORM_MAX_PATH];

/** Store_Open: no automatic checkpoint inside a commit. */
void Wal_Init()
{
	BuildPath(Path_SM, s_WalPath, sizeof(s_WalPath), "data/sqlite/titan_local.sq3-wal");
	SQL_FastQuery(g_DB, "PRAGMA wal_autocheckpoint=0");
}

/** Persist timer (5 s): checkpoint an empty server, or any server past WAL_MAX_BYTES. */
void Wal_Tick()
{
	static int s_NextForced;
	int bytes = FileSize(s_WalPath);
	if (bytes >= WAL_MAX_BYTES && GetTime() >= s_NextForced)
	{
		s_NextForced = GetTime() + 60;
		LogMessage("%s WAL reached %d bytes without a round end: checkpoint with players on", PLUGIN_TAG, bytes);
		Wal_Checkpoint();
	}
	else if (bytes >= WAL_IDLE_BYTES && !Wal_HumansOn())
	{
		Wal_Checkpoint();
	}
}

/** Round end: a checkpoint only on a very long map. The same pages change again and again, so waiting costs little. */
void Wal_RoundEnd()
{
	if (FileSize(s_WalPath) >= WAL_ROUND_BYTES)
	{
		Wal_Checkpoint();
	}
}

/**
 * Copy the WAL into the database and truncate it, so its file size measures
 * the WAL again for Wal_Tick. The write that follows restarts the WAL and
 * syncs its header now instead of in the next game frame.
 */
void Wal_Checkpoint()
{
	if (g_iTxDepth > 0)
	{
		return;
	}
	int bytes = FileSize(s_WalPath);
	float start = GetEngineTime();
	if (!SQL_FastQuery(g_DB, "PRAGMA wal_checkpoint(TRUNCATE)"))
	{
		char error[256];
		SQL_GetError(g_DB, error, sizeof(error));
		LogError("%s WAL checkpoint failed: %s", PLUGIN_TAG, error);
		return;
	}
	int ms = RoundToNearest((GetEngineTime() - start) * 1000.0);
	if (ms >= WAL_SLOW_MS && Wal_HumansOn())
	{
		LogMessage("%s the checkpoint of a %d KB WAL took %d ms with players on", PLUGIN_TAG, bytes / 1024, ms);
	}
	Clock_Save(true);
}

static bool Wal_HumansOn()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsHumanClient(client))
		{
			return true;
		}
	}
	return false;
}
