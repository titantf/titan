// Tests of titan-api/lanes_pure.sp on a real SQLite file: a player's own action leaves apart from everybody's counters.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../titan-api/lanes_pure.sp"

#define NOW 1000

static Database s_DB;

public Plugin myinfo =
{
	name = "Titan tests: titan-api lanes",
	author = "Titan",
	description = "SourceMod tests of titan-api/lanes_pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-api-lanes");
	char error[256];
	s_DB = SQLite_UseDatabase("titan_test_lanes", error, sizeof(error));
	AssertTrue("the test database opens", s_DB != null);
	if (s_DB != null)
	{
		Run("DROP TABLE IF EXISTS outbox");
		Run("DROP TABLE IF EXISTS player_chain");
		Run("CREATE TABLE outbox (seq INTEGER PRIMARY KEY, type TEXT, steamid TEXT, chain TEXT, immediate INTEGER, deadline_at INTEGER, attempts INTEGER, occurred_at INTEGER NOT NULL DEFAULT 990)");
		Run("CREATE TABLE player_chain (steamid TEXT PRIMARY KEY, next_try_at INTEGER)");
		// A opens a crate after some counters; B only plays; the server ends a wave; C joins and opens a crate at once.
		Run("INSERT INTO outbox (seq, type, steamid, chain, immediate, deadline_at, attempts) VALUES (1, 'counters.delta', 'A', 'A', 0, 0, 0), (2, 'store.use', 'A', 'A', 1, 1015, 0), (3, 'counters.delta', 'B', 'B', 0, 0, 0), (4, 'mvm.wave', '', '#mvm.wave', 1, 0, 0), (5, 'session.start', 'C', 'C', 0, 0, 0), (6, 'store.use', 'C', 'C', 1, 1015, 0)");
		// D's crate was sent once and waits for its next try; E's counters finish a goal: nobody waits for them.
		Run("INSERT INTO outbox (seq, type, steamid, chain, immediate, deadline_at, attempts) VALUES (7, 'store.use', 'D', 'D', 1, 1015, 1), (8, 'counters.delta', 'E', 'E', 1, 0, 0)");
		Run("INSERT INTO player_chain VALUES ('A', 2000), ('D', 1001)");
		Tests_Run("The player's action has its own lane", Test_Press);
		Tests_Run("The rest goes together", Test_Main);
		Tests_Run("The server's rows wait for a player's action", Test_Busy);
		Tests_Run("One lane takes everything", Test_OneLane);
		Tests_Run("A second try comes back in its lane", Test_Retry);
		Tests_Run("A reroll has the player's lane too", Test_Reroll);
		Tests_Run("The server's rows wait for a player who joins", Test_Joining);
		Run("DROP TABLE outbox");
		Run("DROP TABLE player_chain");
		delete s_DB;
	}
	Tests_End();
}

static void Run(const char[] sql)
{
	AssertTrue("the statement ran", SQL_FastQuery(s_DB, sql));
}

static void Expect(const char[] what, int lane, bool pressLane, bool pressBusy, int now, const char[] expected)
{
	char where[LANES_WHERE_LEN], sql[LANES_WHERE_LEN + 128], error[256], found[64];
	Lanes_Where(lane, pressLane, pressBusy, where, sizeof(where));
	Format(sql, sizeof(sql), "SELECT o.seq FROM outbox o LEFT JOIN player_chain c ON c.steamid = o.chain WHERE %s ORDER BY o.seq", where);
	DBStatement stmt = SQL_PrepareQuery(s_DB, sql, error, sizeof(error));
	if (stmt == null)
	{
		PrintToServer("prepare failed: %s", error);
	}
	AssertTrue("the statement is valid", stmt != null);
	SQL_BindParamInt(stmt, 0, now);
	AssertTrue("the statement ran", SQL_Execute(stmt));
	while (SQL_FetchRow(stmt))
	{
		Format(found, sizeof(found), "%s%s%d", found, found[0] != '\0' ? "," : "", SQL_FetchInt(stmt, 0));
	}
	delete stmt;
	AssertStrEq(what, found, expected);
}

static void Test_Press()
{
	Expect("the crate and what came before it", LANE_PRESS, true, false, NOW, "1,2");
}

static void Test_Main()
{
	Expect("everything else", LANE_MAIN, true, false, NOW, "3,4,5,6,8");
}

static void Test_Busy()
{
	Expect("only the players' rows", LANE_MAIN, true, true, NOW, "3,5,6,8");
}

static void Test_OneLane()
{
	Expect("all that is ready", LANE_MAIN, false, false, NOW, "1,2,3,4,5,6,8");
}

static void Test_Retry()
{
	Expect("the crate again", LANE_PRESS, true, false, NOW + 1, "1,2,7");
}

/** G rerolls after some counters. The plugin queues a reroll without a deadline, so it is not an immediate row (#3468). */
static void Test_Reroll()
{
	Run("INSERT INTO outbox (seq, type, steamid, chain, immediate, deadline_at, attempts) VALUES (10, 'counters.delta', 'G', 'G', 0, 0, 0), (11, 'items.loadout.reroll', 'G', 'G', 0, 0, 0)");
	Expect("the reroll and what came before it", LANE_PRESS, true, false, NOW, "1,2,10,11");
	Expect("not in the other lane as well", LANE_MAIN, true, false, NOW, "3,4,5,6,8");
	Expect("with one lane it goes there", LANE_MAIN, false, false, NOW, "1,2,3,4,5,6,8,10,11");
	Run("INSERT INTO player_chain VALUES ('G', 1001)");
	Expect("it waits for its next try", LANE_PRESS, true, false, NOW, "1,2");
	Run("DELETE FROM player_chain WHERE steamid = 'G'");
	Run("INSERT INTO outbox (seq, type, steamid, chain, immediate, deadline_at, attempts) VALUES (9, 'session.start', 'G', 'G', 0, 0, 0)");
	Expect("not before the join is sent", LANE_PRESS, true, false, NOW, "1,2");
	Expect("it goes together with the join", LANE_MAIN, true, false, NOW, "3,4,5,6,8,9,10,11");
	Run("DELETE FROM outbox WHERE seq IN (9, 10, 11)");
}

/** F's session.start failed and waits for its next try: a wave that names F would be refused without it. */
static void Test_Joining()
{
	Run("DELETE FROM outbox WHERE seq IN (5, 6)");
	Run("INSERT INTO outbox (seq, type, steamid, chain, immediate, deadline_at, attempts) VALUES (9, 'session.start', 'F', 'F', 0, 0, 1)");
	Run("INSERT INTO player_chain VALUES ('F', 1008)");
	Expect("the wave waits, the other players do not", LANE_MAIN, true, false, NOW, "3,8");
	Expect("the same with one lane", LANE_MAIN, false, false, NOW, "1,2,3,8");
	Expect("the wave goes together with the join", LANE_MAIN, true, false, NOW + 8, "3,4,8,9");
	Run("UPDATE player_chain SET next_try_at = 1900 WHERE steamid = 'F'");
	Expect("not yet after 34 s", LANE_MAIN, true, false, NOW + 24, "3,8");
	Expect("after 35 s the wave goes alone", LANE_MAIN, true, false, NOW + 25, "3,4,8");
	Run("DELETE FROM outbox WHERE seq = 9");
	Expect("the player is known: nothing to wait for", LANE_MAIN, true, false, NOW, "3,4,8");
}
