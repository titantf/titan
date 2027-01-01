// Tests of titan-api/outbox_upkeep.sp on a real SQLite file: a long outage is tidied up a little each tick, and no
// counter is lost or doubled by it. Run: game/tests/plugin-tests.sh "titan-api-queue" <out>.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <ripext>
#undef REQUIRE_PLUGIN
#include <titan/api>
#define REQUIRE_PLUGIN

#include "harness.sp"

#include "../titan-api/pure.sp"
#include "../titan-api/lanes_pure.sp"
#include "../titan-api/globals.sp"

#define WAIT_DEADLINE_SECONDS 15

int s_iTold;

// What the queue uses of the rest of titan-api.
void UUIDv4(char[] buffer, int maxlen) { strcopy(buffer, maxlen, "test"); }
void MakeEventId(int seq, char[] buffer, int maxlen) { Format(buffer, maxlen, "test:%d", seq); }
int TitanAPI_NowInternal() { return GetTime(); }
bool IsHumanClient(int client) { return client > 0; }
bool Autoplay_AllowEvent(int client, const char[] type, JSONObject payload) { return client >= 0 && type[0] != '\0' && payload != null; }
bool Wait_IsWaited(const char[] type) { return type[0] == '\0'; }
void Wait_Begin(int seq, const char[] steamid, const char[] type, bool hasDeadline) { }
bool Sync_LaneStalled() { return false; }
void Sync_TryFlush(bool force) { g_bFlushRequested = force; }
void Callbacks_Add(const char[] eventId, Handle plugin, Function fn, any data) { }
bool Players_EnsureSession(int client) { return client > 0; }
int Players_FindBySteamId(const char[] steamid) { return steamid[0] == '\0' ? -1 : 0; }
void Counters_MoveInFlight(int client, int fromSeq, int toSeq) { }
void Wal_Init() { }
Database Wal_Open(const char[] name, char[] error, int maxlength) { return SQLite_UseDatabase(name, error, maxlength); }
bool Wal_HumansOn() { return false; }

void Results_Dispatch(const char[] eventId, const char[] type, const char[] steamid, TitanEventStatus status, const char[] code, JSONObject result)
{
	s_iTold += eventId[0] != '\0' && type[0] != '\0' && steamid[0] != '\0' && status == TitanEvent_Dropped && StrEqual(code, "OVERFLOW") && result == null ? 1 : 0;
}

#include "../titan-api/store_check.sp"
#include "../titan-api/store.sp"
#include "../titan-api/outbox.sp"
#include "../titan-api/outbox_upkeep.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-api queue",
	author = "Titan",
	description = "SourceMod tests of titan-api/outbox_upkeep.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-api-queue");
	char error[256];
	g_DB = SQLite_UseDatabase("titan_test_queue", error, sizeof(error));
	AssertTrue("the test database opens", g_DB != null);
	Run("PRAGMA synchronous=OFF");
	Run("DROP TABLE IF EXISTS outbox");
	Run("DROP TABLE IF EXISTS player_chain");
	Run("DROP TABLE IF EXISTS schema_version");
	AssertTrue("the tables of the plugin", Store_Migrate());
	Tests_Run("A dropped row leaves its chain whole", Test_Relink);
	Tests_Run("One tick does a little", Test_Step);
	Tests_Run("Many ticks do the rest", Test_Rest);
	Tests_Run("Players who stay on do not hold it up", Test_Busy);
	Tests_Run("The API is back halfway", Test_Online);
	Tests_Run("A session that cannot be merged", Test_Skip);
	Tests_Run("Too many rows that may go", Test_Overflow);
	delete g_DB;
	Tests_End();
}

void Run(const char[] sql)
{
	if (!SQL_FastQuery(g_DB, sql))
	{
		char error[256];
		SQL_GetError(g_DB, error, sizeof(error));
		PrintToServer("query failed: %s", error);
		AssertTrue("the statement ran", false);
	}
}

/** An outage: 101 counter rows of each of 100 players, in turn. P1 has 1, 101 ... 10001 and P0 has 100, 200 ... 10100. */
void Fill()
{
	Run("DELETE FROM outbox");
	Run("DELETE FROM player_chain");
	Run("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 10100) INSERT INTO outbox (seq, type, class, steamid, session_id, prev_seq, payload, occurred_at, chain) SELECT i, 'counters.delta', 'progress', 'P' || (i % 100), 'S' || (i % 100), MAX(i - 100, 0), '{\"counters\":[{\"delta\":2,\"key\":\"xp:kill\"}],\"from\":' || i || ',\"to\":' || (i + 1) || '}', i, 'P' || (i % 100) FROM n");
	Run("INSERT INTO player_chain (steamid, last_seq) SELECT chain, MAX(seq) FROM outbox GROUP BY chain");
	Outbox_RefreshCount();
	g_State = TitanApi_Degraded;
}

int Rows()
{
	return Store_QueryInt("SELECT COUNT(*) FROM outbox");
}

/** What the server would add up for the player. */
int SumOf(const char[] steamid)
{
	int sum;
	char payload[PAYLOAD_BUF];
	DBStatement stmt = Store_Prepare("SELECT payload FROM outbox WHERE steamid = ?");
	SQL_BindParamString(stmt, 0, steamid, false);
	Store_Exec(stmt);
	while (SQL_FetchRow(stmt))
	{
		SQL_FetchString(stmt, 0, payload, sizeof(payload));
		JSONObject row = JSONObject.FromString(payload);
		JSONArray list = view_as<JSONArray>(row.Get("counters"));
		JSONObject entry = view_as<JSONObject>(list.Get(0));
		sum += entry.GetInt("delta");
		delete entry;
		delete list;
		delete row;
	}
	delete stmt;
	return sum;
}

void Test_Relink()
{
	Fill();
	Outbox_DropUnsent(201, "dropped", "TEST");
	AssertEq("the next row follows the one before", Store_QueryInt("SELECT prev_seq FROM outbox WHERE seq = 301"), 101);
	AssertEq("another player's row stays", Store_QueryInt("SELECT prev_seq FROM outbox WHERE seq = 302"), 202);
	Outbox_DropUnsent(10001, "dropped", "TEST");
	AssertEq("the chain ends one row earlier", Store_QueryInt("SELECT last_seq FROM player_chain WHERE steamid = 'P1'"), 9901);
	AssertEq("another player's chain stays", Store_QueryInt("SELECT last_seq FROM player_chain WHERE steamid = 'P2'"), 10002);
	AssertEq("two rows are gone", Rows(), 10098);
}

void Test_Step()
{
	Fill();
	Outbox_Compact();
	AssertEq("the start of it does nothing yet", Rows(), 10100);
	Outbox_CompactStep();
	AssertEq("one row holds what 25 held", Rows(), 10100 - (COMPACT_ROWS - 1));
	AssertEq("the player's sum is the same", SumOf("P0"), 202);
	AssertEq("the transaction is over", g_iTxDepth, 0);
}

void Test_Rest()
{
	int most, before;
	for (int i = 0; i < 400; i++)
	{
		before = g_iOutboxCount;
		Outbox_CompactStep();
		if (before - g_iOutboxCount > most)
		{
			most = before - g_iOutboxCount;
		}
	}
	AssertTrue("never more than a little in one tick", most < COMPACT_ROWS);
	AssertTrue("it ends at the lower mark", Rows() <= OUTBOX_COMPACT_TO && Rows() > OUTBOX_COMPACT_TO - COMPACT_ROWS);
	AssertEq("the count is right", g_iOutboxCount, Rows());
	AssertEq("the first player had three turns", Store_QueryInt("SELECT COUNT(*) FROM outbox WHERE steamid = 'P0'"), 101 - 3 * (COMPACT_ROWS - 1));
	AssertEq("the last one had two", Store_QueryInt("SELECT COUNT(*) FROM outbox WHERE steamid = 'P99'"), 101 - 2 * (COMPACT_ROWS - 1));
	AssertEq("with the whole sum", SumOf("P0"), 202);
	AssertEq("the newest row stays", Store_QueryInt("SELECT MAX(seq) FROM outbox WHERE steamid = 'P0'"), 10100);
	AssertEq("it follows the next one that is left", Store_QueryInt("SELECT prev_seq FROM outbox WHERE seq = 10100"), 2800);
}

/** Twelve players stay on: each second one of them gets a row. They must not take every turn. */
void Test_Busy()
{
	Fill();
	Outbox_Compact();
	char player[128], sql[768];
	for (int i = 0; i < 300; i++)
	{
		Format(player, sizeof(player), "(SELECT steamid FROM player_chain WHERE steamid < 'P2' ORDER BY steamid LIMIT 1 OFFSET %d)", i % 12);
		Format(sql, sizeof(sql), "INSERT INTO outbox (type, class, steamid, session_id, prev_seq, payload, occurred_at, chain) SELECT 'counters.delta', 'progress', steamid, 'S' || substr(steamid, 2), last_seq, '{\"counters\":[{\"delta\":2,\"key\":\"xp:kill\"}],\"from\":1,\"to\":2}', 1, steamid FROM player_chain WHERE steamid = %s", player);
		Run(sql);
		Run("UPDATE player_chain SET last_seq = (SELECT MAX(outbox.seq) FROM outbox WHERE outbox.chain = player_chain.steamid) WHERE steamid < 'P2'");
		Outbox_RefreshCount();
		Outbox_CompactStep();
	}
	AssertTrue("the backlog goes down to the lower mark", Rows() <= OUTBOX_COMPACT_TO + 100);
	AssertEq("a player who stayed on lost nothing", SumOf("P0"), 202 + 25 * 2);
	AssertEq("nor did one who left", SumOf("P99"), 202);
}

void Test_Online()
{
	Fill();
	Outbox_Compact();
	g_State = TitanApi_Online;
	Outbox_CompactStep();
	g_State = TitanApi_Degraded;
	Outbox_CompactStep();
	AssertEq("the rows are sent as they are", Rows(), 10100);
}

void Test_Skip()
{
	Fill();
	// 9 keys of its own in each row: 25 rows have more than one event may hold.
	Run("UPDATE outbox SET payload = replace('{\"counters\":[{\"delta\":1,\"key\":\"a#\"},{\"delta\":1,\"key\":\"b#\"},{\"delta\":1,\"key\":\"c#\"},{\"delta\":1,\"key\":\"d#\"},{\"delta\":1,\"key\":\"e#\"},{\"delta\":1,\"key\":\"f#\"},{\"delta\":1,\"key\":\"g#\"},{\"delta\":1,\"key\":\"h#\"},{\"delta\":1,\"key\":\"i#\"}],\"from\":1,\"to\":2}', '#', seq) WHERE steamid = 'P0'");
	Outbox_Compact();
	Outbox_CompactStep();
	AssertEq("its rows stay", Rows(), 10100);
	Outbox_CompactStep();
	AssertEq("the next session is merged", Rows(), 10100 - (COMPACT_ROWS - 1));
	AssertEq("not the first one", Store_QueryInt("SELECT COUNT(*) FROM outbox WHERE steamid = 'P0'"), 101);
}

void Test_Overflow()
{
	g_State = TitanApi_Online;
	Outbox_CompactStep(); // the one before ends
	g_State = TitanApi_Degraded;
	Fill();
	Run("DELETE FROM outbox WHERE seq > 40");
	Run("UPDATE outbox SET type = 'chat.message', class = 'social'");
	g_iOutboxCount = OUTBOX_MAX_ROWS + COMPACT_ROWS + 5;
	Outbox_Compact();
	Outbox_CompactStep();
	AssertEq("the oldest chat goes first", Store_QueryInt("SELECT MIN(seq) FROM outbox"), COMPACT_ROWS + 1);
	for (int i = 0; i < 5; i++)
	{
		Outbox_CompactStep();
	}
	AssertEq("only what is above the cap", Rows(), 10);
	AssertEq("each one is told", s_iTold, COMPACT_ROWS + 5);
}
