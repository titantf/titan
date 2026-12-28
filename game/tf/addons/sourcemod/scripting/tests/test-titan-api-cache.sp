// Tests of titan-api/snapshot_rows.sp on a real SQLite file: the rows come out right, and only changed ones are written.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <profiler>

#include "harness.sp"

#define PATH_LEN 160
#define VALUE_LEN 512
#define PLAYER "76561190000000001"
#define OTHER "76561190000000002"

Database g_DB; // not static: snapshot_rows.sp uses it

DBStatement Store_Prepare(const char[] sql)
{
	char error[256];
	DBStatement stmt = SQL_PrepareQuery(g_DB, sql, error, sizeof(error));
	if (stmt == null)
	{
		PrintToServer("prepare failed: %s", error);
	}
	AssertTrue("the statement is valid", stmt != null);
	return stmt;
}

bool Store_Exec(DBStatement stmt)
{
	bool ok = SQL_Execute(stmt);
	AssertTrue("the statement ran", ok);
	return ok;
}

#include "../titan-api/snapshot_flat.sp"
#include "../titan-api/snapshot_rows.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-api snapshot cache",
	author = "Titan",
	description = "SourceMod tests of titan-api/snapshot_rows.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-api-cache");
	char error[256];
	g_DB = SQLite_UseDatabase("titan_test_cache", error, sizeof(error));
	AssertTrue("the test database opens", g_DB != null);
	if (g_DB != null)
	{
		SQL_FastQuery(g_DB, "DROP TABLE IF EXISTS snapshot_values");
		SQL_FastQuery(g_DB, "CREATE TABLE snapshot_values (steamid TEXT NOT NULL, path TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (steamid, path))");
		Tests_Run("The rows move to one tree", Test_OneTree);
		Tests_Run("A move that fails loses nothing", Test_OneTreeFails);
		Tests_Run("A section is stored", Test_First);
		Tests_Run("The same section writes nothing", Test_Same);
		Tests_Run("Only changed rows are written", Test_Changed);
		Tests_Run("Other rows stay", Test_Others);
		Tests_Run("One value", Test_One);
		Tests_Run("Contracts are not stored", Test_Contracts);
		Tests_Run("The old values of some sections leave the memory", Test_Flat);
		Tests_Run("A player with thousands of values", Test_Time);
		SQL_FastQuery(g_DB, "DROP TABLE snapshot_values");
		delete g_DB;
	}
	Tests_End();
}

static int Number(const char[] sql)
{
	DBResultSet rs = SQL_Query(g_DB, sql);
	int value = rs != null && rs.FetchRow() ? rs.FetchInt(0) : -1;
	delete rs;
	return value;
}

/** Stores a section written as "path=value" parts; returns how many rows SQLite wrote or deleted. */
static int Replace(const char[] steamid, const char[] section, const char[] list)
{
	StringMap want = new StringMap();
	char parts[8][64], pair[2][64];
	int n = list[0] == '\0' ? 0 : ExplodeString(list, " ", parts, sizeof(parts), sizeof(parts[]));
	for (int i = 0; i < n; i++)
	{
		ExplodeString(parts[i], "=", pair, sizeof(pair), sizeof(pair[]));
		want.SetString(pair[0], pair[1]);
	}
	int before = Number("SELECT total_changes()");
	SnapRows_Replace(steamid, section, want);
	delete want;
	return Number("SELECT total_changes()") - before;
}

static void AssertRows(const char[] what, const char[] steamid, const char[] expected)
{
	char sql[256], got[512];
	Format(sql, sizeof(sql), "SELECT group_concat(p, ' ') FROM (SELECT path || '=' || value AS p FROM snapshot_values WHERE steamid = '%s' ORDER BY path)", steamid);
	DBResultSet rs = SQL_Query(g_DB, sql);
	if (rs != null && rs.FetchRow())
	{
		rs.FetchString(0, got, sizeof(got));
	}
	delete rs;
	AssertTrue(what, StrEqual(got, expected));
}

void Test_First()
{
	AssertEq("three rows written", Replace(PLAYER, "pay", "pay.a=1 pay.b=2 pay.c="), 3);
	AssertRows("all three are there", PLAYER, "pay.a=1 pay.b=2 pay.c=");
}

void Test_Same()
{
	AssertEq("nothing written", Replace(PLAYER, "pay", "pay.a=1 pay.b=2 pay.c="), 0);
	AssertRows("the rows are the same", PLAYER, "pay.a=1 pay.b=2 pay.c=");
}

void Test_Changed()
{
	AssertEq("one changed, one new, one gone", Replace(PLAYER, "pay", "pay.a=1 pay.b=3 pay.d=4"), 3);
	AssertRows("the new section", PLAYER, "pay.a=1 pay.b=3 pay.d=4");
}

void Test_Others()
{
	Replace(OTHER, "pay", "pay.a=9");
	Replace(PLAYER, "payment", "payment.a=5");
	AssertEq("an empty section deletes its rows", Replace(PLAYER, "pay", ""), 3);
	AssertRows("a section with a longer name stays", PLAYER, "payment.a=5");
	AssertRows("another player's rows stay", OTHER, "pay.a=9");
}

void Test_One()
{
	int before = Number("SELECT total_changes()");
	DBStatement ins = SnapRows_PrepareInsert();
	SnapRows_Insert(ins, OTHER, "pay.a", "9");
	AssertEq("the same value writes nothing", Number("SELECT total_changes()") - before, 0);
	SnapRows_Insert(ins, OTHER, "pay.a", "10");
	SnapRows_Insert(ins, OTHER, "pay.b", "1");
	delete ins;
	AssertEq("a changed and a new value", Number("SELECT total_changes()") - before, 2);
	AssertRows("both are stored", OTHER, "pay.a=10 pay.b=1");
}

void Test_Contracts()
{
	AssertFalse("the section", SnapRows_IsStored("challenges"));
	AssertFalse("a path in it", SnapRows_IsStored("challenges.items.0.id"));
	AssertTrue("a longer name is another section", SnapRows_IsStored("challengesdone.a"));
	AssertTrue("a shorter one too", SnapRows_IsStored("challenge"));
	SQL_FastQuery(g_DB, "DELETE FROM snapshot_values");
	AssertEq("nothing written", Replace(PLAYER, "challenges", "challenges.items.0.id=a"), 0);
	DBStatement ins = SnapRows_PrepareInsert();
	SnapRows_Insert(ins, PLAYER, "challenges.items.0.progress", "5");
	delete ins;
	AssertRows("no single value either", PLAYER, "");
	// What an older version left behind.
	SQL_FastQuery(g_DB, "INSERT INTO snapshot_values VALUES ('" ... PLAYER ... "', 'challenges.items.0.id', 'a'), ('" ... PLAYER ... "', 'challenges.items.length', '1'), ('"
		... PLAYER ... "', 'challengesdone.a', '1'), ('" ... PLAYER ... "', 'cards.a', '1'), ('" ... OTHER ... "', 'challenges.items.0.id', 'b')");
	AssertEq("the old ones go", Replace(PLAYER, "challenges", "challenges.items.0.id=c"), 2);
	AssertRows("the other sections stay", PLAYER, "cards.a=1 challengesdone.a=1");
	AssertRows("another player's rows stay", OTHER, "challenges.items.0.id=b");
	AssertEq("then nothing is written", Replace(PLAYER, "challenges", "challenges.items.0.id=c"), 0);
}

/** The table of the first version, with rows in it, becomes the one that all other tests here run on. */
void Test_OneTree()
{
	char error[256];
	SQL_FastQuery(g_DB, "INSERT INTO snapshot_values VALUES ('" ... OTHER ... "', 'cards.b', '2'), ('" ... PLAYER ... "', 'challenges.items.0.id', 'a'), ('" ... PLAYER ... "', 'challengesdone.a', '1'), ('"
		... OTHER ... "', 'cards.a', ''), ('" ... PLAYER ... "', 'cards.a', '1')");
	AssertTrue("the first version's table is seen", SnapRows_IsOldTable());
	AssertTrue("the rows are moved", SnapRows_MoveToOneTree(error, sizeof(error)));
	AssertFalse("one time is enough", SnapRows_IsOldTable());
	AssertRows("the first player's rows, without the old contracts", PLAYER, "cards.a=1 challengesdone.a=1");
	AssertRows("the other player's rows", OTHER, "cards.a= cards.b=2");
	AssertEq("only one table is left", Number("SELECT COUNT(*) FROM sqlite_master WHERE name LIKE 'snapshot%'"), 1);
	AssertEq("without an index of its own", Number("SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND tbl_name = 'snapshot_values'"), 0);
	char result[64];
	DBResultSet rs = SQL_Query(g_DB, "PRAGMA quick_check");
	if (rs != null && rs.FetchRow())
	{
		rs.FetchString(0, result, sizeof(result));
	}
	delete rs;
	AssertTrue("the file is whole", StrEqual(result, "ok"));
	SQL_FastQuery(g_DB, "DELETE FROM snapshot_values");
}

/** Something in the way: nothing is lost and no transaction stays open. */
void Test_OneTreeFails()
{
	char error[256];
	Replace(PLAYER, "pay", "pay.a=1");
	SQL_FastQuery(g_DB, "CREATE TABLE snapshot_tree (a)");
	AssertFalse("the move stops", SnapRows_MoveToOneTree(error, sizeof(error)));
	AssertTrue("the reason is told", error[0] != '\0');
	AssertRows("the rows are still there", PLAYER, "pay.a=1");
	AssertTrue("a new transaction can start", SQL_FastQuery(g_DB, "BEGIN IMMEDIATE") && SQL_FastQuery(g_DB, "ROLLBACK"));
	SQL_FastQuery(g_DB, "DROP TABLE snapshot_tree");
	SQL_FastQuery(g_DB, "DELETE FROM snapshot_values");
}

void Test_Flat()
{
	StringMap flat = new StringMap(), names = new StringMap();
	char text[8];
	flat.SetString("pay.a", "1");
	flat.SetString("pay.b.c", "2");
	flat.SetString("payment.a", "3");
	flat.SetString("loadout.slots.1", "4");
	flat.SetString("pay", "5");
	names.SetValue("pay", true);
	names.SetValue("loadout", true);
	names.SetValue("absent", true);
	SnapFlat_Remove(flat, names);
	AssertEq("only the two sections went", flat.Size, 2);
	AssertTrue("a section with a longer name stays", flat.GetString("payment.a", text, sizeof(text)) && StrEqual(text, "3"));
	AssertTrue("a value without a section stays", flat.ContainsKey("pay"));
	names.Clear();
	SnapFlat_Remove(flat, names);
	AssertEq("no section takes nothing", flat.Size, 2);
	delete flat;
	delete names;
}

#define SECTIONS 25
#define VALUES 120 // in each section: 3,000 in all, like the players with the most

/** Also prints the milliseconds of each part of an answer that changes nothing, for the players' freezes (#2834). */
void Test_Time()
{
	StringMap flat = new StringMap(), names = new StringMap();
	StringMap want[SECTIONS];
	char section[64], path[PATH_LEN];
	SQL_FastQuery(g_DB, "BEGIN");
	for (int s = 0; s < SECTIONS; s++)
	{
		FormatEx(section, sizeof(section), "section%d", s);
		names.SetValue(section, true);
		want[s] = new StringMap();
		for (int v = 0; v < VALUES; v++)
		{
			FormatEx(path, sizeof(path), "%s.items.%d.name", section, v);
			flat.SetString(path, "a value of a normal length");
			want[s].SetString(path, "a value of a normal length");
		}
		StringMap first = want[s].Clone();
		SnapRows_Replace(PLAYER, section, first);
		delete first;
	}
	SQL_FastQuery(g_DB, "COMMIT");

	Profiler clock = new Profiler();
	int before = Number("SELECT total_changes()");
	clock.Start();
	SQL_FastQuery(g_DB, "BEGIN");
	for (int s = 0; s < SECTIONS; s++)
	{
		FormatEx(section, sizeof(section), "section%d", s);
		SnapRows_Replace(PLAYER, section, want[s]);
	}
	SQL_FastQuery(g_DB, "COMMIT");
	clock.Stop();
	float rows = clock.Time * 1000.0;
	AssertEq("the same values write nothing", Number("SELECT total_changes()") - before, 0);

	clock.Start();
	for (int s = 0; s < SECTIONS; s++)
	{
		FormatEx(section, sizeof(section), "none%d.", s);
		OldWalk(flat, section);
	}
	clock.Stop();
	float old = clock.Time * 1000.0;

	clock.Start();
	SnapFlat_Remove(flat, names);
	clock.Stop();
	float walk = clock.Time * 1000.0;
	PrintToServer("%d values in %d sections: rows %.1f ms, a walk for each section %.1f ms, one walk %.1f ms",
		SECTIONS * VALUES, SECTIONS, rows, old, walk);
	AssertEq("all are out of memory", flat.Size, 0);
	AssertTrue("one walk takes less than half", walk * 2.0 < old);
	for (int s = 0; s < SECTIONS; s++)
	{
		delete want[s];
	}
	delete clock;
	delete flat;
	delete names;
}

/** The way before #2834: all keys again for each section. */
static void OldWalk(StringMap flat, const char[] prefix)
{
	char key[PATH_LEN];
	int len = strlen(prefix);
	StringMapSnapshot keys = flat.Snapshot();
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, key, sizeof(key));
		if (strncmp(key, prefix, len) == 0)
		{
			flat.Remove(key);
		}
	}
	delete keys;
}
