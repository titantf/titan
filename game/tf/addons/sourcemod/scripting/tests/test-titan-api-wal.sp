// Tests of titan-api/wal.sp on a real SQLite file: a save on the second connection copies everything while the first one writes.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"

#define PLUGIN_TAG "[Test]"
#define ROWS 4000

Database g_DB; // not static: wal.sp uses it
int g_iTxDepth;

static int s_Written;
static int s_Ticks;
static float s_Longest;

void Clock_Save(bool force = false)
{
	if (force)
	{
		SQL_FastQuery(g_DB, "UPDATE t SET v = 'clock' WHERE id = 0");
	}
}

bool IsHumanClient(int client)
{
	return IsClientInGame(client) && !IsFakeClient(client);
}

#include "../titan-api/wal.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-api saves",
	author = "Titan",
	description = "SourceMod tests of titan-api/wal.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-api-wal");
	Tests_Run("The WAL fills", Test_Fill);
	Tests_Run("A save starts", Test_Start);
	CreateTimer(0.1, Timer_Write, _, TIMER_REPEAT);
}

/** The game writes on while the save runs. */
static Action Timer_Write(Handle timer)
{
	s_Ticks++;
	float start = GetEngineTime();
	char sql[96];
	FormatEx(sql, sizeof(sql), "UPDATE t SET v = 'late %d' WHERE id = %d", s_Written + 1, s_Written + 1);
	if (SQL_FastQuery(g_DB, sql))
	{
		s_Written++;
	}
	float took = GetEngineTime() - start;
	s_Longest = took > s_Longest ? took : s_Longest;
	if (Wal_IsSaving() && s_Ticks < 300)
	{
		return Plugin_Continue;
	}
	PrintToServer("%d writes beside the save, the longest %.1f ms", s_Written, s_Longest * 1000.0);
	Tests_Run("The save ends and no write fails", Test_Ended);
	Tests_Run("A save starts while the game writes nothing", Test_StartQuiet);
	s_Ticks = 0;
	CreateTimer(0.1, Timer_Quiet, _, TIMER_REPEAT);
	return Plugin_Stop;
}

static Action Timer_Quiet(Handle timer)
{
	if (Wal_IsSaving() && ++s_Ticks < 300)
	{
		return Plugin_Continue;
	}
	Tests_Run("The save starts the WAL again, not the game", Test_Restarted);
	Tests_Run("Every row is there", Test_Rows);
	Tests_Run("A save in the game frame still works", Test_Checkpoint);
	Tests_Run("The database opens again", Test_Reopen);
	Tests_End();
	return Plugin_Stop;
}

static int Number(const char[] sql, int column = 0)
{
	DBResultSet rs = SQL_Query(g_DB, sql);
	int number = rs != null && rs.FetchRow() ? rs.FetchInt(column) : -1;
	delete rs;
	return number;
}

static void Test_Fill()
{
	char error[256];
	char index[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, index, sizeof(index), "data/sqlite/titan_test_wal.sq3-shm");
	DeleteFile(index);
	g_DB = Wal_Open("titan_test_wal", error, sizeof(error));
	AssertTrue("the test database opens", g_DB != null);
	AssertTrue("the game holds it alone", Wal_IsAlone());
	SQL_FastQuery(g_DB, "PRAGMA journal_mode=WAL");
	SQL_FastQuery(g_DB, "PRAGMA synchronous=NORMAL");
	SQL_FastQuery(g_DB, "PRAGMA busy_timeout=50");
	Wal_Init();
	SQL_FastQuery(g_DB, "DROP TABLE IF EXISTS t");
	SQL_FastQuery(g_DB, "CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT NOT NULL)");
	char sql[256];
	FormatEx(sql, sizeof(sql), "WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < %d) INSERT INTO t SELECT i, hex(zeroblob(1500)) FROM n", ROWS - 1);
	AssertTrue("the rows are written", SQL_FastQuery(g_DB, sql));
	AssertTrue("the rows are changed", SQL_FastQuery(g_DB, "UPDATE t SET v = v || 'x'"));
	AssertEq("all rows", Number("SELECT COUNT(*) FROM t"), ROWS);
	// The WAL is long enough for more than one part of its index. As a file, another program could cut it under the game.
	AssertTrue("the index of the WAL is no file", !FileExists(index));
}

static void Test_Start()
{
	Wal_Tick();
	AssertTrue("no save without a large WAL of titan_local", !Wal_IsSaving());
	Wal_SaveBeside();
	AssertTrue("the save runs", Wal_IsSaving());
}

static void Test_Ended()
{
	AssertTrue("the save ended", !Wal_IsSaving());
	AssertEq("no write failed", s_Written, s_Ticks);
}

static void Test_StartQuiet()
{
	AssertTrue("many pages change", SQL_FastQuery(g_DB, "UPDATE t SET v = v WHERE v NOT LIKE 'late %'"));
	Wal_SaveBeside();
	AssertTrue("the save runs", Wal_IsSaving());
}

static void Test_Restarted()
{
	AssertTrue("the save ended", !Wal_IsSaving());
	// The game has written nothing since. The commit that starts the WAL again waits for the disk, so it must be there already (#2834).
	int frames = Number("PRAGMA wal_checkpoint(PASSIVE)", 1);
	PrintToServer("%d pages in the WAL", frames);
	AssertEq("the WAL holds one page", frames, 1);
	AssertEq("calls wait for a lock as long as before", Number("PRAGMA busy_timeout"), 50);
	AssertTrue("the game writes on", SQL_FastQuery(g_DB, "UPDATE t SET v = 'last' WHERE id = 399"));
}

static void Test_Rows()
{
	AssertEq("all rows", Number("SELECT COUNT(*) FROM t"), ROWS);
	AssertEq("the late rows", Number("SELECT COUNT(*) FROM t WHERE v LIKE 'late %'"), s_Written);
	AssertEq("the other rows", Number("SELECT COUNT(*) FROM t WHERE length(v) = 3001"), ROWS - s_Written - 1);
	AssertEq("the file is whole", Number("SELECT COUNT(*) FROM pragma_quick_check WHERE quick_check = 'ok'"), 1);
}

static void Test_Checkpoint()
{
	Wal_Checkpoint();
	AssertEq("the WAL is empty but for the clock", Number("PRAGMA wal_checkpoint(PASSIVE)", 1), 1);
	AssertEq("the clock is saved", Number("SELECT COUNT(*) FROM t WHERE v = 'clock'"), 1);
}

/** As at a reload of the plugin: the next open finds what the last one wrote. */
static void Test_Reopen()
{
	delete g_DB;
	char error[256];
	g_DB = Wal_Open("titan_test_wal", error, sizeof(error));
	AssertTrue("the database opens again, beside the connection of the saves", g_DB != null && Wal_IsAlone());
	AssertEq("all rows", Number("SELECT COUNT(*) FROM t"), ROWS);
}
