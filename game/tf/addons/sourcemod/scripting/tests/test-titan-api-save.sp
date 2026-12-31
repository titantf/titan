// Tests of titan-api/snapshot_save.sp on a real SQLite file: the file always has the website's last answer, and a
// player's answer sends only its changes to the database (#2834).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <profiler>
#include <ripext>

#include "harness.sp"

#define PATH_LEN 160
#define VALUE_LEN 512
#define REV_LEN 20
#define PLAYER "76561190000000001"
#define CLIENT 1
#define SECTIONS 25
#define VALUES 120 // in each section: 3,000 in all, like the players with the most
#define ROUNDS 9 // of each measured answer; the fastest counts, the machine does other work too

// Not static: the files under test use these.
Database g_DB;
StringMap g_Flat[MAXPLAYERS + 1];
StringMap g_Revs[MAXPLAYERS + 1];
char g_sSteamId[MAXPLAYERS + 1][24];

/** Statements sent to SQLite. */
static int s_iCalls;
/** What the plugin has not sent to the website yet. */
static char s_sUnsent[VALUE_LEN];
static bool s_bCommitFails;

bool Store_Begin()
{
	return SQL_FastQuery(g_DB, "BEGIN IMMEDIATE");
}

bool Store_Commit()
{
	if (s_bCommitFails)
	{
		SQL_FastQuery(g_DB, "ROLLBACK");
		return false;
	}
	return SQL_FastQuery(g_DB, "COMMIT");
}

void ClassPicks_OnValue(int client, const char[] path)
{
	AssertTrue("a value with a path", client == CLIENT && path[0] != '\0');
}

void ClassPicks_OnSectionRemoved(int client, const char[] section)
{
	AssertTrue("a section with a name", client == CLIENT && section[0] != '\0');
}

void Players_KeepUnsentSettings(int client)
{
	if (s_sUnsent[0] != '\0')
	{
		Players_SetOnlyHere(client, "settings.unsent", s_sUnsent);
	}
}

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
	s_iCalls++;
	bool ok = SQL_Execute(stmt);
	AssertTrue("the statement ran", ok);
	return ok;
}

#include "../titan-api/snapshot_flat.sp"
#include "../titan-api/snapshot_rows.sp"
#include "../titan-api/snapshot_save.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-api saves",
	author = "Titan",
	description = "SourceMod tests of titan-api/snapshot_save.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-api-save");
	char error[256];
	g_DB = SQLite_UseDatabase("titan_test_save", error, sizeof(error));
	AssertTrue("the test database opens", g_DB != null);
	if (g_DB != null)
	{
		// As in store.sp and wal.sp. Without them every save waits until the disk has it, which a save of the plugin does not do.
		SQL_FastQuery(g_DB, "PRAGMA journal_mode=WAL");
		SQL_FastQuery(g_DB, "PRAGMA synchronous=NORMAL");
		SQL_FastQuery(g_DB, "PRAGMA wal_autocheckpoint=0");
		SQL_FastQuery(g_DB, "DROP TABLE IF EXISTS snapshot_values");
		SQL_FastQuery(g_DB, "CREATE TABLE snapshot_values (steamid TEXT NOT NULL, path TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY (steamid, path)) WITHOUT ROWID");
		SQL_FastQuery(g_DB, "DROP TABLE IF EXISTS snapshot_cache");
		SQL_FastQuery(g_DB, "CREATE TABLE snapshot_cache (steamid TEXT NOT NULL, section TEXT NOT NULL, rev TEXT NOT NULL, fetched_at INTEGER NOT NULL, PRIMARY KEY (steamid, section))");
		Tests_Run("An answer is stored", Test_SaveFirst);
		Tests_Run("The same answer reads and writes no value", Test_SaveSame);
		Tests_Run("A change of the server's own is not taken for the file's", Test_SaveOnlyHere);
		Tests_Run("A save that fails is made good", Test_SaveFails);
		Tests_Run("Many answers, and the file is always the last one", Test_SaveMany);
		Tests_Run("A player with thousands of values", Test_Time);
		SQL_FastQuery(g_DB, "DROP TABLE snapshot_cache");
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

/** A player joins: the memory is empty, and holds the file's rows when `read`. */
static void Join(bool read)
{
	delete g_Flat[CLIENT];
	delete g_Revs[CLIENT];
	g_Flat[CLIENT] = new StringMap();
	g_Revs[CLIENT] = new StringMap();
	strcopy(g_sSteamId[CLIENT], sizeof(g_sSteamId[]), PLAYER);
	Players_FileForget(CLIENT);
	if (!read)
	{
		return;
	}
	DBResultSet rs = SQL_Query(g_DB, "SELECT path, value FROM snapshot_values WHERE steamid = '" ... PLAYER ... "'");
	char path[PATH_LEN], value[VALUE_LEN];
	while (rs != null && rs.FetchRow())
	{
		rs.FetchString(0, path, sizeof(path));
		rs.FetchString(1, value, sizeof(value));
		g_Flat[CLIENT].SetString(path, value);
	}
	delete rs;
	Players_FileKnown(CLIENT);
}

/** An answer from the website; returns how many rows of values SQLite wrote or deleted. */
static int Answer(const char[] json, int sections)
{
	JSONObject flat = JSONObject.FromString(json);
	JSONObject revs = JSONObject.FromString("{\"pay\":\"7\",\"challenges\":\"8\"}");
	ArrayList updated = new ArrayList(ByteCountToCells(64));
	int before = Number("SELECT total_changes()");
	Players_SaveFlat(CLIENT, flat, revs, updated);
	AssertEq("the sections that the other plugins hear about", updated.Length, sections);
	delete updated;
	delete revs;
	delete flat;
	return Number("SELECT total_changes()") - before - (s_bCommitFails ? 0 : sections); // one row for each version
}

static void AssertValue(const char[] what, const char[] path, const char[] expected)
{
	char value[VALUE_LEN];
	AssertTrue(what, g_Flat[CLIENT].GetString(path, value, sizeof(value)) && StrEqual(value, expected));
}

void Test_SaveFirst()
{
	Join(true);
	AssertEq("four values, and no contract", Answer("{\"pay\":{\"pay.a\":\"1\",\"pay.b\":\"\"},\"cards\":{\"cards.a\":\"2\",\"cards.b\":\"3\"},\"challenges\":{\"challenges.a\":\"4\"}}", 3), 4);
	AssertRows("they are in the file", PLAYER, "cards.a=2 cards.b=3 pay.a=1 pay.b=");
	AssertValue("the contract is in memory", "challenges.a", "4");
	AssertEq("the version is stored", Number("SELECT rev FROM snapshot_cache WHERE section = 'pay'"), 7);
	AssertEq("but not the contracts' one", Number("SELECT COUNT(*) FROM snapshot_cache WHERE section = 'challenges' AND rev = ''"), 1);
}

void Test_SaveSame()
{
	Join(true);
	int calls = s_iCalls;
	AssertEq("nothing written", Answer("{\"pay\":{\"pay.a\":\"1\",\"pay.b\":\"\"},\"cards\":{\"cards.a\":\"2\",\"cards.b\":\"3\"}}", 2), 0);
	AssertEq("only the two versions reach SQLite", s_iCalls - calls, 2);
	AssertEq("one changed, one new, one gone", Answer("{\"pay\":{\"pay.a\":\"5\",\"pay.c\":\"6\"}}", 1), 3);
	AssertRows("the other section stays", PLAYER, "cards.a=2 cards.b=3 pay.a=5 pay.c=6");
	AssertEq("a contract that is gone is no work for the file", Answer("{\"challenges\":{\"challenges.b\":\"1\"}}", 1) + Answer("{\"challenges\":{}}", 1), 0);
}

void Test_SaveOnlyHere()
{
	SQL_FastQuery(g_DB, "DELETE FROM snapshot_values");
	Join(true);
	Answer("{\"settings\":{\"settings.a\":\"1\",\"settings.b\":\"1\"}}", 1);
	Players_SetOnlyHere(CLIENT, "settings.a", "2");
	AssertRows("the file still has the old one", PLAYER, "settings.a=1 settings.b=1");
	AssertEq("the website confirms it: written, though memory had it", Answer("{\"settings\":{\"settings.a\":\"2\",\"settings.b\":\"1\"}}", 1), 1);
	AssertRows("the file has it too", PLAYER, "settings.a=2 settings.b=1");
	Players_SetOnlyHere(CLIENT, "settings.a", "3");
	AssertEq("the website refuses it: the file is right already", Answer("{\"settings\":{\"settings.a\":\"2\",\"settings.b\":\"1\"}}", 1), 0);
	AssertValue("the memory follows the website", "settings.a", "2");
	strcopy(s_sUnsent, sizeof(s_sUnsent), "9");
	Answer("{\"settings\":{\"settings.a\":\"2\"}}", 1);
	AssertValue("a setting that is not sent yet stays", "settings.unsent", "9");
	AssertRows("in memory only", PLAYER, "settings.a=2");
	s_sUnsent[0] = '\0';
	AssertEq("then the website has it", Answer("{\"settings\":{\"settings.a\":\"2\",\"settings.unsent\":\"9\"}}", 1), 1);
	AssertRows("and the file", PLAYER, "settings.a=2 settings.unsent=9");
}

void Test_SaveFails()
{
	SQL_FastQuery(g_DB, "DELETE FROM snapshot_values");
	Join(true);
	Answer("{\"pay\":{\"pay.a\":\"1\",\"pay.b\":\"1\"}}", 1);
	s_bCommitFails = true;
	Answer("{\"pay\":{\"pay.a\":\"2\"}}", 1);
	s_bCommitFails = false;
	AssertRows("the file stays as it was", PLAYER, "pay.a=1 pay.b=1");
	Answer("{\"pay\":{\"pay.a\":\"2\"}}", 1);
	AssertRows("the same answer again repairs it", PLAYER, "pay.a=2");
	Join(false);
	Answer("{\"pay\":{\"pay.c\":\"3\"}}", 1);
	AssertRows("so does the first answer without a read at the join", PLAYER, "pay.c=3");
}

/** 300 answers, small updates, own changes, joins and failed saves in any order. */
void Test_SaveMany()
{
	SetRandomSeed(2834);
	SQL_FastQuery(g_DB, "DELETE FROM snapshot_values");
	Join(true);
	StringMap want = new StringMap();
	char path[PATH_LEN], section[16], value[8];
	int wrong;
	for (int round = 0; round < 300; round++)
	{
		int what = GetRandomInt(0, 9);
		FormatEx(section, sizeof(section), "s%d", GetRandomInt(0, 2));
		FormatEx(path, sizeof(path), "%s.%d", section, GetRandomInt(0, 5));
		IntToString(GetRandomInt(0, 2), value, sizeof(value));
		if (what == 0)
		{
			Join(GetRandomInt(0, 3) > 0);
		}
		else if (what <= 2)
		{
			Players_SetOnlyHere(CLIENT, path, value);
		}
		else if (what == 3)
		{
			DBStatement ins = SnapRows_PrepareInsert();
			Players_SaveHot(CLIENT, path, value, ins);
			delete ins;
			want.SetString(path, value);
		}
		else
		{
			s_bCommitFails = what == 4;
			RandomAnswer(section, s_bCommitFails ? null : want);
			s_bCommitFails = false;
		}
		wrong += CountWrong(want);
	}
	AssertEq("rows that are not the website's last ones", wrong, 0);
	delete want;
}

static void RandomAnswer(const char[] section, StringMap want)
{
	JSONObject flat = new JSONObject(), values = new JSONObject();
	ArrayList updated = new ArrayList(ByteCountToCells(64));
	char path[PATH_LEN], value[8];
	for (int i = 0; i < 6; i++)
	{
		FormatEx(path, sizeof(path), "%s.%d", section, i);
		if (want != null)
		{
			want.Remove(path);
		}
		if (GetRandomInt(0, 2) > 0)
		{
			IntToString(GetRandomInt(0, 2), value, sizeof(value));
			values.SetString(path, value);
			if (want != null)
			{
				want.SetString(path, value);
			}
		}
	}
	flat.Set(section, values);
	Players_SaveFlat(CLIENT, flat, null, updated);
	delete updated;
	delete values;
	delete flat;
}

static int CountWrong(StringMap want)
{
	int rows, wrong;
	char path[PATH_LEN], value[VALUE_LEN], expected[VALUE_LEN];
	DBResultSet rs = SQL_Query(g_DB, "SELECT path, value FROM snapshot_values WHERE steamid = '" ... PLAYER ... "'");
	while (rs != null && rs.FetchRow())
	{
		rows++;
		rs.FetchString(0, path, sizeof(path));
		rs.FetchString(1, value, sizeof(value));
		wrong += want.GetString(path, expected, sizeof(expected)) && StrEqual(value, expected) ? 0 : 1;
	}
	delete rs;
	return wrong + (rows == want.Size ? 0 : 1);
}

/** Also prints the milliseconds of an answer for the players' freezes (#2834): the first one, the same again with a read of the file, and without. */
void Test_Time()
{
	SQL_FastQuery(g_DB, "DELETE FROM snapshot_values");
	JSONObject flat = new JSONObject();
	char section[64], path[PATH_LEN];
	for (int s = 0; s < SECTIONS; s++)
	{
		FormatEx(section, sizeof(section), "section%d", s);
		JSONObject values = new JSONObject();
		for (int v = 0; v < VALUES; v++)
		{
			FormatEx(path, sizeof(path), "%s.items.%d.name", section, v);
			values.SetString(path, "a value of a normal length");
		}
		flat.Set(section, values);
		delete values;
	}
	Join(true);
	float first = SaveTime(flat);
	AssertEq("all are stored", Number("SELECT COUNT(*) FROM snapshot_values"), SECTIONS * VALUES);
	int calls = s_iCalls;
	float same = SaveTime(flat);
	AssertEq("the same answer sends only the versions to SQLite", s_iCalls - calls, SECTIONS);
	float read, slowSame = same, slowRead;
	for (int i = 0; i < ROUNDS; i++)
	{
		Players_FileForget(CLIENT);
		float ms = SaveTime(flat);
		read = i == 0 || ms < read ? ms : read;
		slowRead = ms > slowRead ? ms : slowRead;
		Players_FileKnown(CLIENT);
		ms = SaveTime(flat);
		same = ms < same ? ms : same;
		slowSame = ms > slowSame ? ms : slowSame;
	}
	PrintToServer("%d values in %d sections: the first save %.1f ms, the same answer %.1f to %.1f ms, with a read of the file %.1f to %.1f ms",
		SECTIONS * VALUES, SECTIONS, first, same, slowSame, read, slowRead);
	AssertTrue("it is faster than with a read of the file", same < read);
	delete flat;
	delete g_Flat[CLIENT];
	delete g_Revs[CLIENT];
}

static float SaveTime(JSONObject flat)
{
	ArrayList updated = new ArrayList(ByteCountToCells(64));
	Profiler clock = new Profiler();
	clock.Start();
	Players_SaveFlat(CLIENT, flat, null, updated);
	clock.Stop();
	float ms = clock.Time * 1000.0;
	delete clock;
	delete updated;
	return ms;
}
