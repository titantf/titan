// titan-api: WAL checkpoints only when a stall does not matter (#1145).
//
// A checkpoint copies the WAL into titan_local.sq3 and fsyncs both files.
// SQLite ran one inside whichever commit pushed the WAL past 1000 pages, so it
// landed in a game frame: 50-150 ms hitches for every player at once. Now the
// main connection never checkpoints by itself (wal_autocheckpoint=0). It does so
// at map end and on a server without human players, where nobody feels it.
//
// Its length follows the number of different pages in the WAL, not the WAL's
// size: about 1 to 1.6 ms each on our disks, nearly all of it the fsync of the
// database. A long map on HK MvM made that 1039 ms with players on (#2587).
// So with players on, a second connection does it on SourceMod's database
// thread, and the game goes on (Wal_SaveBeside).
//
// Every commit still goes to the WAL as before (synchronous=NORMAL), so a srcds
// crash loses nothing. Each changed page costs disk time in every save, so
// write only what changed (snapshot_rows.sp, #2587).

/** WAL size that forces a checkpoint in a game frame: 512 MB, only when the saves beside the game fail. */
#define WAL_MAX_BYTES 536870912
/** WAL size worth a checkpoint on a server without human players. */
#define WAL_IDLE_BYTES 1048576
/** WAL size worth a save beside the game. The file keeps its size until the map ends, so WAL_SAVE_SECONDS sets the pace. */
#define WAL_SAVE_BYTES 67108864
/** Seconds between two saves beside the game. */
#define WAL_SAVE_SECONDS 600
/** A checkpoint this long with players on is logged. */
#define WAL_SLOW_MS 100
/** PRAGMA busy_timeout of the game's connection: how long a call waits for a lock. */
#define STORE_BUSY_MS "50"
/** The same while the second connection starts the WAL again. */
#define WAL_RESTART_BUSY_MS "1000"

static char s_WalPath[PLATFORM_MAX_PATH];

/** Does the game hold the database alone? See Wal_Open. */
static bool s_Alone;

/**
 * Open data/sqlite/<name>.sq3 for this process alone (SQLite's "unix-excl").
 *
 * SQLite's index of the WAL is else a file that every process maps into its
 * memory (-shm). On 1 Jan 2027 that file was cut to its first 32 KB under the
 * running game, and the next commit that needed the rest ended the server with
 * SIGBUS. Held alone, the index is the game's own memory, and another program
 * that opens the file is told that it is locked.
 *
 * Where that fails (Windows, or another program has the file open), the
 * database opens as before.
 */
Database Wal_Open(const char[] name, char[] error, int maxlength)
{
	s_Alone = false;
	Database db = SQLite_UseDatabase(name, error, maxlength);
	char file[PLATFORM_MAX_PATH];
	if (db == null || !Wal_FileOf(db, file, sizeof(file)))
	{
		return db;
	}
	// Nothing has read the file yet, so this connection has no lock and no index.
	delete db;
	char why[256];
	db = Wal_Connect(file, "vfs=unix-excl", why, sizeof(why));
	if (db != null)
	{
		// The lock comes with the first read. Without the short wait, a program that has the file open holds up the load.
		SQL_FastQuery(db, "PRAGMA busy_timeout=50");
		DBResultSet rs = SQL_Query(db, "SELECT COUNT(*) FROM sqlite_master");
		if (rs != null)
		{
			delete rs;
			s_Alone = true;
			return db;
		}
		SQL_GetError(db, why, sizeof(why));
		delete db;
	}
	LogMessage("%s the local database is shared with other programs: %s", PLUGIN_TAG, why);
	return SQLite_UseDatabase(name, error, maxlength);
}

/** Is the index of the WAL the game's own memory? */
bool Wal_IsAlone()
{
	return s_Alone;
}

/** The full path as SQLite knows it: the server's own folder is not the game folder. */
static bool Wal_FileOf(Database db, char[] file, int maxlength)
{
	file[0] = '\0';
	DBResultSet rs = SQL_Query(db, "PRAGMA database_list");
	if (rs != null && rs.FetchRow())
	{
		rs.FetchString(2, file, maxlength);
	}
	delete rs;
	return file[0] != '\0';
}

static Database Wal_Connect(const char[] file, const char[] options, char[] error, int maxlength)
{
	char uri[PLATFORM_MAX_PATH + 64];
	FormatEx(uri, sizeof(uri), "file:%s?%s", file, options);
	KeyValues kv = new KeyValues("titan_local");
	kv.SetString("driver", "sqlite");
	kv.SetString("database", uri);
	Database db = SQL_ConnectCustom(kv, error, maxlength, false);
	delete kv;
	return db;
}

/** Store_Open: no automatic checkpoint inside a commit. */
void Wal_Init()
{
	BuildPath(Path_SM, s_WalPath, sizeof(s_WalPath), "data/sqlite/titan_local.sq3-wal");
	SQL_FastQuery(g_DB, "PRAGMA wal_autocheckpoint=0");
}

/** Persist timer (5 s): checkpoint an empty server, save beside the game on one with players. */
void Wal_Tick()
{
	static int s_NextForced;
	static int s_NextSave;
	int bytes = FileSize(s_WalPath);
	if (bytes >= WAL_IDLE_BYTES && !Wal_HumansOn())
	{
		Wal_Checkpoint();
	}
	else if (bytes >= WAL_MAX_BYTES && GetTime() >= s_NextForced)
	{
		s_NextForced = GetTime() + 60;
		LogMessage("%s WAL reached %d bytes: checkpoint with players on", PLUGIN_TAG, bytes);
		Wal_Checkpoint();
	}
	else if (bytes >= WAL_SAVE_BYTES && GetTime() >= s_NextSave)
	{
		s_NextSave = GetTime() + WAL_SAVE_SECONDS;
		Wal_SaveBeside();
	}
}

/** Passes of one save at most, see Wal_OnPass. */
#define WAL_PASSES 8

/** The second connection: opened at the first save beside the game. */
static Database s_SaveDB;
/** Pass that runs now, 0 = no save runs. */
static int s_Pass;
/** WAL pages that the pass before found. */
static int s_Frames;
static float s_SaveStart;

/**
 * Copy the WAL into the database on SourceMod's database thread, without a wait
 * for the game: a PASSIVE checkpoint blocks no reader and no writer.
 *
 * SourceMod opens SQLite in shared cache mode, where two connections to one
 * file share one lock, and the main thread would wait for it. cache=private
 * gives this connection a cache and a lock of its own.
 */
void Wal_SaveBeside()
{
	if (Wal_IsSaving() || (s_SaveDB == null && !Wal_OpenBeside()))
	{
		return;
	}
	s_Pass = 1;
	s_Frames = 0;
	s_SaveStart = GetEngineTime();
	Wal_NextPass();
}

/** Is a save beside the game running? */
bool Wal_IsSaving()
{
	return s_Pass > 0;
}

static bool Wal_OpenBeside()
{
	char file[PLATFORM_MAX_PATH];
	char error[256] = "no path";
	if (Wal_FileOf(g_DB, file, sizeof(file)))
	{
		// Both connections must open the file in the same way: they share its lock and the index.
		s_SaveDB = Wal_Connect(file, s_Alone ? "cache=private&vfs=unix-excl" : "cache=private", error, sizeof(error));
	}
	if (s_SaveDB == null)
	{
		LogError("%s no second connection for the saves: %s", PLUGIN_TAG, error);
		return false;
	}
	return true;
}

static void Wal_NextPass()
{
	s_SaveDB.Query(Wal_OnPass, "PRAGMA wal_checkpoint(PASSIVE)", _, DBPrio_Low);
}

/**
 * One pass copies what the WAL held at its start. Commits made meanwhile need
 * another, much shorter pass. When a pass finds nothing new, the next commit
 * starts the WAL again from its beginning, and the file stops growing
 * (Wal_RestartBeside).
 */
static void Wal_OnPass(Database db, DBResultSet rs, const char[] error, any data)
{
	if (rs == null || !rs.FetchRow())
	{
		s_Pass = 0;
		LogError("%s save beside the game failed: %s", PLUGIN_TAG, error);
		return;
	}
	int frames = rs.FetchInt(1);
	int copied = rs.FetchInt(2);
	bool done = s_Pass > 1 && frames <= s_Frames && copied >= frames;
	if (!done && s_Pass < WAL_PASSES)
	{
		s_Pass++;
		s_Frames = frames;
		Wal_NextPass();
		return;
	}
	LogMessage("%s saved a %d KB WAL beside the game in %d ms, %d passes, %d pages left", PLUGIN_TAG, FileSize(s_WalPath) / 1024,
		RoundToNearest((GetEngineTime() - s_SaveStart) * 1000.0), s_Pass, frames - copied);
	if (copied < frames)
	{
		s_Pass = 0;
		return;
	}
	Wal_RestartBeside();
}

/**
 * The commit that starts the WAL again waits until the disk has its new header.
 * In a game frame that holds up all players (#2834), so the second connection
 * makes that commit. It changes no data: nothing reads user_version.
 *
 * It holds the write lock while it waits. A commit of the game in that moment
 * waits for it, as it did for its own header, instead of failing after 50 ms.
 */
static void Wal_RestartBeside()
{
	SQL_FastQuery(g_DB, "PRAGMA busy_timeout=" ... WAL_RESTART_BUSY_MS);
	s_SaveDB.Query(Wal_OnRestart, "PRAGMA user_version=1", _, DBPrio_Low);
}

static void Wal_OnRestart(Database db, DBResultSet rs, const char[] error, any data)
{
	SQL_FastQuery(g_DB, "PRAGMA busy_timeout=" ... STORE_BUSY_MS);
	s_Pass = 0;
	if (error[0] != '\0')
	{
		// No harm: the next commit of the game starts the WAL again, as before.
		LogMessage("%s the WAL was not started again beside the game: %s", PLUGIN_TAG, error);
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

bool Wal_HumansOn()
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
