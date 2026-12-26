// Tests of titan-api/snapshot_rows.sp on a real SQLite file: the rows come out right, and only changed ones are written.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"

#define PATH_LEN 160
#define VALUE_LEN 512
#define PLAYER "76561190000000001"
#define OTHER "76561190000000002"

static Database g_DB;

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
		Tests_Run("A section is stored", Test_First);
		Tests_Run("The same section writes nothing", Test_Same);
		Tests_Run("Only changed rows are written", Test_Changed);
		Tests_Run("Other rows stay", Test_Others);
		Tests_Run("One value", Test_One);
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
	int place = Number("SELECT rowid FROM snapshot_values WHERE path = 'pay.b'");
	AssertEq("one changed, one new, one gone", Replace(PLAYER, "pay", "pay.a=1 pay.b=3 pay.d=4"), 3);
	AssertEq("the changed row stays in its place", Number("SELECT rowid FROM snapshot_values WHERE path = 'pay.b'"), place);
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
